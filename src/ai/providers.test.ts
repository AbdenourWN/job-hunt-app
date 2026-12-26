import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runnerFor, type ClaudeRunner } from "@/claude/cli";
import { jsonSchemaOf } from "@/claude/ask";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { MustWait } from "@/lib/must-wait";
import { aiFor, askAI } from "./ask";
import { agyArgs, agyBin, AGY_SETTINGS, agyUsage, antigravityModels, listAntigravityModels } from "./antigravity";
import { codexArgs, codexUsage } from "./codex";
import { chatBody, listModels, type Fetcher } from "./openai";
import { dropAddedNulls, strictSchema } from "./strict";
import { wholePrompt } from "./types";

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
    expect(wholePrompt({ system: "S", prompt: "P", jsonSchema: {}, model: "m", fix: { said: "{}", why: "bad" } })).toMatch(/Your first answer:\n\{\}\n\nYour answer did not match/);
    expect(codexUsage("noise\n" + JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } }), "m")).toMatchObject({ inputTokens: 10, outputTokens: 2 });
  });
});

describe("Antigravity", () => {
  beforeEach(() => setSetting(db, "taskProviders", { fit: "antigravity" }));

  const usage = { input_tokens: 10522, output_tokens: 354, thinking_tokens: 329, cache_read_tokens: 8112, total_tokens: 10876 };
  const answered = (more: Record<string, unknown>) => ({ event: "result", result: { conversation_id: "c", status: "SUCCESS", response: "", duration_seconds: 2, num_turns: 1, usage, ...more } });
  /** An agy whose last event is this one, or that printed only these words. */
  const fakeAgy = (last: Record<string, unknown> | string) =>
    vi.fn<ClaudeRunner>(async () => (typeof last === "string" ? { json: null, output: last, code: 1, durationMs: 900 } : { json: last, output: JSON.stringify(last), code: 0, durationMs: 900 }));

  it("gets our instructions first on stdin, the shape in a file, an empty folder, and a no to every tool", async () => {
    const seen: Record<string, unknown> = {};
    const antigravity = fakeAgy("");
    antigravity.mockImplementationOnce(async (args, input, cwd) => {
      const file = (flag: string) => JSON.parse(readFileSync(args[args.indexOf(flag) + 1], "utf8")) as unknown;
      Object.assign(seen, { schema: file("--json-schema"), settings: file("--settings"), input, folder: cwd && existsSync(cwd) ? readdirSync(cwd) : [], dir: path.dirname(cwd!) });
      return { json: answered({ structured_output: { score: 64, reason: "Close" } }), output: "", code: 0, durationMs: 900 };
    });
    expect(await askAI(db, question, undefined, { antigravity })).toEqual({ score: 64, reason: "Close" });
    expect(String(seen.input)).toMatch(/^[^\n]+\n$/);
    expect(JSON.parse(String(seen.input))).toEqual({ event: "user", message: { content: "Instructions:\nYou score fit.\n\nQuestion:\nJob: … Candidate: …" } });
    expect(seen.schema).toMatchObject({ type: "object", required: ["score", "reason"] });
    expect(seen.settings).toEqual(AGY_SETTINGS);
    expect(seen.folder).toEqual([]);
    expect(existsSync(String(seen.dir))).toBe(false);
    expect(db.select().from(claudeCalls).get()).toMatchObject({ provider: "antigravity", model: "test-model", inputTokens: 2410, cacheReadTokens: 8112, outputTokens: 354, costUsd: 0, ok: true });
  });

  it("denies every kind of action its documentation lists, and never skips its permissions", () => {
    expect(AGY_SETTINGS.permissions.deny.map((rule) => rule.replace("(*)", ""))).toEqual(["read_file", "write_file", "read_url", "execute_url", "download_url", "command", "unsandboxed", "mcp"]);
    expect(agyArgs({ model: "gemini-helium-high" }, "s.json", "t.json").join(" ")).toBe("--input-format stream-json --output-format stream-json --json-schema s.json --settings t.json --disable-slash-commands --model gemini-helium-high");
    expect(agyArgs({ model: "" }, "s.json", "t.json")).not.toContain("--model");
  });

  it("reads the answer from the text when there is no structured one, and asks once more when its shape is wrong", async () => {
    const antigravity = fakeAgy(answered({ response: '{"score": 80, "reason": "Fixed"}\n' }));
    antigravity.mockResolvedValueOnce({ json: answered({ response: "I think it fits." }), output: "", code: 0, durationMs: 900 });
    expect(await askAI(db, question, undefined, { antigravity })).toEqual({ score: 80, reason: "Fixed" });
    expect(JSON.parse(antigravity.mock.calls[1][1]).message.content).toMatch(/Your first answer:\nI think it fits\.\n\nYour answer did not match/);
  });

  it("waits on a usage limit, and says what to do when you aren't signed in, it hangs or it isn't there", async () => {
    const says = (last: Record<string, unknown> | string) => askAI(db, question, undefined, { antigravity: fakeAgy(last) });
    await expect(says(answered({ status: "ERROR", error: "RESOURCE_EXHAUSTED: quota reached" }))).rejects.toBeInstanceOf(MustWait);
    await expect(says("error: authentication required")).rejects.toThrow("Antigravity could not answer: you aren't signed in: run agy login in a terminal");
    await expect(says('{"event":"init","init":{}}\nAntigravity did not answer within 5 minutes.')).rejects.toThrow(/did not answer within 5 minutes\..*run agy update/);
    await expect(says("spawn agy.exe ENOENT")).rejects.toThrow("its program, agy, isn't on this computer");
    await expect(says(answered({ status: "ERROR", error: "invalid model selection" }))).rejects.toThrow("Antigravity could not answer: invalid model selection");
    await expect(says('{"event":"init","init":{}}')).rejects.toThrow("agy stopped with code 1 and gave no answer");
  });

  it("works with a real program that speaks its documented format", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-fake-agy-"));
    const script = path.join(dir, "agy.mjs");
    // As the docs show it: an init event, steps, and a result once stdin is closed.
    writeFileSync(
      script,
      `let input = "";
      for await (const chunk of process.stdin) input += chunk;
      const say = (e) => process.stdout.write(JSON.stringify(e) + "\\n");
      const { event, message } = JSON.parse(input);
      say({ event: "init", init: { cwd: process.cwd(), tools: ["run_command"], permission_mode: "strict" } });
      say({ event: "step_update", step_update: { state: "DONE", step_type: "agent_response", text_delta: "é".repeat(5000) } });
      const structured_output = { score: event === "user" ? message.content.length : 0, reason: "é" };
      say({ event: "result", result: { status: "SUCCESS", response: JSON.stringify(structured_output), structured_output, usage: { input_tokens: 9, output_tokens: 1 } } });
      process.stderr.write("a tool was denied\\n");`,
      "utf8",
    );
    try {
      const run = runnerFor(process.execPath, "Antigravity");
      expect(await askAI(db, question, undefined, { antigravity: (args, prompt, cwd) => run([script, ...args], prompt, cwd) })).toEqual({ score: wholePrompt({ ...question, jsonSchema: {} }).length, reason: "é" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists the models your account gets", async () => {
    const out = "gemini-4-neon-xhigh           Gemini Neon (XHigh)\ngemini-3.8-flash-high         Gemini 3.8 Flash (High)\nAnything else it says\n";
    expect((await listAntigravityModels(async () => ({ code: 0, out }))).map((m) => [m.id, m.name])).toEqual([["gemini-4-neon-xhigh", "Gemini Neon (XHigh)"], ["gemini-3.8-flash-high", "Gemini 3.8 Flash (High)"]]);
    await expect(listAntigravityModels(async () => ({ code: 1, out: "error: authentication required" }))).rejects.toThrow("run agy login");
    await expect(listAntigravityModels(async () => ({ code: null, out: "" }))).rejects.toThrow("agy did not list its models");
  });

  it("asks for that list once for all of Settings, and again after it failed", async () => {
    const run = vi.fn(async () => ({ code: 0, out: "gemini-helium-high  Gemini Helium (High)" })).mockResolvedValueOnce({ code: 1, out: "error: authentication required" });
    await expect(antigravityModels(run, 0)).rejects.toThrow();
    await Promise.all([antigravityModels(run, 1000), antigravityModels(run, 2000), antigravityModels(run, 200_000)]);
    expect(run).toHaveBeenCalledTimes(2);
    await antigravityModels(run, 400_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("is found where its installer puts it, before the PATH knows", () => {
    expect(agyBin("win32", () => true)).toMatch(/\\agy\\bin\\agy\.exe$/);
    expect(agyBin("win32", () => false)).toBe("agy.exe");
    expect(agyBin("linux", () => false)).toBe("agy");
  });

  it("counts cached tokens once", () => {
    expect(agyUsage(usage, "")).toMatchObject({ model: "antigravity", inputTokens: 2410, cacheReadTokens: 8112, outputTokens: 354, costUsd: 0 });
    expect(agyUsage(undefined, "m")).toMatchObject({ model: "m", inputTokens: 0, outputTokens: 0 });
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
