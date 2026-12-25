import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ClaudeRunner } from "@/claude/cli";
import { jsonSchemaOf } from "@/claude/ask";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { MustWait } from "@/lib/must-wait";
import { aiFor, askAI } from "./ask";
import { codexArgs, codexPrompt, codexUsage } from "./codex";
import { chatBody, listModels, type Fetcher } from "./openai";
import { dropAddedNulls, strictSchema } from "./strict";

let db: AppDb;
const Score = z.object({ score: z.number().int().min(0).max(100), reason: z.string(), note: z.string().optional() });
const question = { task: "fit" as const, purpose: "fit", system: "You score fit.", prompt: "Job: … Candidate: …", schema: Score, model: "test-model" };
const router = { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.example/api/v1/", apiKey: "sk-or-test-1234" };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const chat = (content: string, usage: Record<string, unknown> = { prompt_tokens: 500, completion_tokens: 30, cost: 0.0012 }) =>
  json({ model: "openai/test-mini", choices: [{ message: { role: "assistant", content } }], usage });
const fakeFetch = (...replies: Response[]) => {
  const fn = vi.fn<Fetcher>();
  for (const r of replies) fn.mockResolvedValueOnce(r);
  return fn;
};
const sentBody = (fn: ReturnType<typeof fakeFetch>, call = 0) => JSON.parse(String(fn.mock.calls[call][1]?.body)) as Record<string, unknown>;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "aiProviders", [router]);
});

describe("which AI answers", () => {
  it("is Claude until you pick another for a task", () => {
    expect(aiFor(db, "fit").id).toBe("claude");
    setSetting(db, "taskProviders", { fit: "openrouter", draft: "codex" });
    expect(aiFor(db, "fit")).toMatchObject({ kind: "api", name: "OpenRouter" });
    expect(aiFor(db, "draft").kind).toBe("codex");
    expect(aiFor(db, "gmail").id).toBe("claude");
  });

  it("says so when the AI picked was removed, rather than asking Claude instead", async () => {
    setSetting(db, "taskProviders", { fit: "gone" });
    await expect(askAI(db, question)).rejects.toThrow(/was removed: pick another in Settings, AI/);
  });

  it("keeps web search on Claude", async () => {
    setSetting(db, "taskProviders", { fit: "openrouter" });
    const fetcher = fakeFetch();
    await expect(askAI(db, { ...question, webSearch: true }, undefined, { fetcher })).rejects.toThrow(/can't search the web/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("an OpenAI-style API (OpenRouter, Ollama, LM Studio)", () => {
  beforeEach(() => setSetting(db, "taskProviders", { fit: "openrouter" }));

  it("sends our instructions, the question and the shape, and records the price it reports", async () => {
    const fetcher = fakeFetch(chat('{"score": 72, "reason": "Python matches"}'));
    expect(await askAI(db, question, undefined, { fetcher })).toEqual({ score: 72, reason: "Python matches" });
    expect(fetcher.mock.calls[0][0]).toBe("https://openrouter.example/api/v1/chat/completions");
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe("Bearer sk-or-test-1234");
    const body = sentBody(fetcher);
    expect(body).toMatchObject({ model: "test-model", messages: [{ role: "system", content: "You score fit." }, { role: "user", content: "Job: … Candidate: …" }] });
    expect(body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "answer", strict: false, schema: { type: "object", required: ["score", "reason"] } } });
    expect(db.select().from(claudeCalls).get()).toMatchObject({ provider: "openrouter", model: "openai/test-mini", inputTokens: 500, outputTokens: 30, costUsd: 0.0012, ok: true });
  });

  it("reads an answer inside a ```json fence, as local models often write", async () => {
    const fetcher = fakeFetch(chat('```json\n{"score": 10, "reason": "Senior"}\n```', {}));
    expect(await askAI(db, question, undefined, { fetcher })).toEqual({ score: 10, reason: "Senior" });
  });

  it("asks once more, told what was wrong, when the shape is wrong; both requests are recorded", async () => {
    const fetcher = fakeFetch(chat('{"score": "high"}'), chat('{"score": 80, "reason": "Fixed"}'));
    expect(await askAI(db, question, undefined, { fetcher })).toEqual({ score: 80, reason: "Fixed" });
    const second = sentBody(fetcher, 1).messages as { role: string; content: string }[];
    expect(second.slice(2)).toEqual([
      { role: "assistant", content: '{"score": "high"}' },
      { role: "user", content: expect.stringMatching(/did not match the required JSON shape/) },
    ]);
    expect(db.select().from(claudeCalls).all().map((c) => c.ok)).toEqual([false, true]);
  });

  it("gives up after the second wrong shape", async () => {
    const fetcher = fakeFetch(chat("not json"), chat("still not"));
    await expect(askAI(db, question, undefined, { fetcher })).rejects.toThrow(/OpenRouter's answer did not have the expected shape/);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("waits, not fails, on a rate limit, until Retry-After says", async () => {
    const fetcher = fakeFetch(json({ error: { message: "Rate limit exceeded: free-models-per-day" } }, 429, { "Retry-After": "120" }));
    const err = await askAI(db, question, undefined, { fetcher }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MustWait);
    expect((err as MustWait).message).toBe("Your OpenRouter usage limit is reached");
    expect((err as MustWait).until.getTime()).toBeGreaterThan(Date.now() + 100_000);
  });

  it("says a refused key plainly", async () => {
    const fetcher = fakeFetch(json({ error: { message: "No auth credentials found" } }, 401));
    await expect(askAI(db, question, undefined, { fetcher })).rejects.toThrow("OpenRouter could not answer: the key was refused: No auth credentials found");
  });

  it("says when the address can't be reached (Ollama not running)", async () => {
    const fetcher = vi.fn<Fetcher>().mockRejectedValue(new TypeError("fetch failed"));
    await expect(askAI(db, question, undefined, { fetcher })).rejects.toThrow(/couldn't reach https:\/\/openrouter.example\/api\/v1 \(fetch failed\)/);
  });

  it("counts OpenRouter's prices against the daily cap", async () => {
    setSetting(db, "dailyCapUsd", 0.001);
    const fetcher = fakeFetch(chat('{"score": 1, "reason": "x"}'));
    await askAI(db, question, undefined, { fetcher });
    await expect(askAI(db, question, undefined, { fetcher })).rejects.toBeInstanceOf(MustWait);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("lists an address's models, OpenRouter's narrowed to those that answer in a set shape", async () => {
    const fetcher = fakeFetch(
      json({ data: [{ id: "b/model", supported_parameters: ["structured_outputs"] }, { id: "a/plain", supported_parameters: ["tools"] }, { id: "a/model", supported_parameters: ["response_format"] }] }),
      json({ data: [{ id: "qwen3:8b" }, { id: "llama3.2:3b" }] }),
    );
    expect((await listModels(router, fetcher)).map((m) => m.id)).toEqual(["a/model", "b/model"]);
    expect((await listModels({ baseUrl: "http://localhost:11434/v1", apiKey: null }, fetcher)).map((m) => m.id)).toEqual(["llama3.2:3b", "qwen3:8b"]);
    expect((fetcher.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("reads each model's name, price per million tokens, context and effort levels", async () => {
    const fetcher = fakeFetch(
      json({
        data: [
          { id: "x/paid", name: "Paid", context_length: 200000, pricing: { prompt: "0.000003", completion: "0.000015" }, reasoning: { supported_efforts: ["max", "xhigh", "high", "medium", "low", "minimal"], default_effort: "medium" } },
          { id: "x/free:free", name: "Free one", pricing: { prompt: "0", completion: "0" }, reasoning: { mandatory: false } },
          { id: "x/local" },
        ],
      }),
    );
    const [free, local, paid] = await listModels(router, fetcher);
    expect(paid).toEqual({ id: "x/paid", name: "Paid", free: false, inPerM: 3, outPerM: 15, context: 200000, efforts: ["low", "medium", "high", "xhigh", "max"], defaultEffort: "medium" });
    expect(free).toMatchObject({ id: "x/free:free", free: true, inPerM: 0, efforts: [], defaultEffort: null });
    expect(local).toEqual({ id: "x/local", name: null, free: false, inPerM: null, outPerM: null, context: null, efforts: [], defaultEffort: null });
  });

  it("sends OpenRouter's effort only when one is set, keeping the thinking out of the answer", () => {
    expect(chatBody({ system: "s", prompt: "p", jsonSchema: {}, model: "m", effort: "high" }).reasoning).toEqual({ effort: "high", exclude: true });
    expect(chatBody({ system: "s", prompt: "p", jsonSchema: {}, model: "m" })).not.toHaveProperty("reasoning");
  });

  it("puts a second try's correction after the first answer", () => {
    const body = chatBody({ system: "s", prompt: "p", jsonSchema: {}, model: "m", fix: { said: "{}", why: "score: required" } });
    expect(body.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
  });
});

describe("Codex", () => {
  beforeEach(() => setSetting(db, "taskProviders", { fit: "codex" }));

  /** A Codex that writes this answer where -o says, and prints these events. */
  const fakeCodex = (answer: string | null, events: unknown[] = [{ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 200, output_tokens: 50, reasoning_output_tokens: 10 } }]) =>
    vi.fn<ClaudeRunner>(async (args) => {
      if (answer !== null) writeFileSync(args[args.indexOf("-o") + 1], answer, "utf8");
      const output = events.map((e) => JSON.stringify(e)).join("\n");
      return { json: events.length ? (events.at(-1) as Record<string, unknown>) : null, output, code: answer === null ? 1 : 0, durationMs: 900 };
    });

  it("runs read-only with no saved session, our instructions first, and the shape with every field required", async () => {
    let schema: Record<string, unknown> = {};
    const codex = fakeCodex('{"score": 64, "reason": "Close", "note": null}');
    codex.mockImplementationOnce(async (args, prompt) => {
      schema = JSON.parse((await import("node:fs")).readFileSync(args[args.indexOf("--output-schema") + 1], "utf8"));
      expect(prompt).toMatch(/^Instructions:\nYou score fit\.\n\nQuestion:\nJob: … Candidate: …$/);
      writeFileSync(args[args.indexOf("-o") + 1], '{"score": 64, "reason": "Close", "note": null}', "utf8");
      return { json: { type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 200, output_tokens: 50, reasoning_output_tokens: 10 } }, output: "", code: 0, durationMs: 900 };
    });
    // The null in the optional field is taken out before the answer is checked.
    expect(await askAI(db, question, undefined, { codex })).toEqual({ score: 64, reason: "Close" });
    expect(schema).toMatchObject({ required: ["score", "reason", "note"], additionalProperties: false, properties: { note: { type: ["string", "null"] } } });
    expect(codex.mock.calls[0][0]).toEqual(expect.arrayContaining(["exec", "--json", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-m", "test-model", "-"]));
    expect(db.select().from(claudeCalls).get()).toMatchObject({ provider: "codex", inputTokens: 1000, cacheReadTokens: 200, outputTokens: 60, costUsd: 0, ok: true });
  });

  it("waits on a usage limit, and fails with Codex's own words otherwise", async () => {
    const limited = fakeCodex(null, [{ type: "error", message: "You've hit your usage limit. Try again later." }]);
    await expect(askAI(db, question, undefined, { codex: limited })).rejects.toBeInstanceOf(MustWait);
    const broken = fakeCodex(null, [{ type: "turn.failed", error: { message: "Not signed in: run codex login" } }]);
    await expect(askAI(db, question, undefined, { codex: broken })).rejects.toThrow("Codex could not answer: Not signed in: run codex login");
  });

  it("builds its arguments and reads its tokens", () => {
    expect(codexArgs({ model: "" }, "s.json", "a.json")).not.toContain("-m");
    expect(codexArgs({ model: "" }, "s.json", "a.json").join(" ")).toContain("--sandbox read-only -c features.shell_tool=false");
    expect(codexPrompt({ system: "S", prompt: "P", jsonSchema: {}, model: "m", fix: { said: "{}", why: "bad" } })).toMatch(/Your first answer:\n\{\}\n\nYour answer did not match/);
    expect(codexUsage("noise\n" + JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } }), "m")).toMatchObject({ inputTokens: 10, outputTokens: 2 });
  });
});

describe("strict shapes", () => {
  const shape = jsonSchemaOf(z.object({ a: z.string(), b: z.number().optional(), c: z.string().nullable(), list: z.array(z.object({ x: z.string(), y: z.string().optional() })) }));

  it("require every field; the optional ones may be null", () => {
    const strict = strictSchema(shape);
    expect(strict.required).toEqual(["a", "b", "c", "list"]);
    expect((strict.properties as Record<string, unknown>).b).toEqual({ type: ["number", "null"] });
    expect((strict.properties as Record<string, unknown>).c).toEqual({ type: ["string", "null"] });
    expect(((strict.properties as Record<string, { items: Record<string, unknown> }>).list.items).required).toEqual(["x", "y"]);
  });

  it("lose the nulls they let in, and keep the ones the app's shape allows", () => {
    expect(dropAddedNulls({ a: "1", b: null, c: null, list: [{ x: "x", y: null }] }, shape)).toEqual({ a: "1", c: null, list: [{ x: "x" }] });
  });
});
