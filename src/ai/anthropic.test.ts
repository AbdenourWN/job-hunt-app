import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { FixAnswer } from "@/draft/fix";
import { DraftAnswer, TailoredAnswer } from "@/draft/prompt";
import { FillAnswer } from "@/apply/prompt";
import { jsonSchemaOf } from "@/claude/ask";
import { FindAnswer } from "@/companies/find-prompt";
import { OpinionsAnswer } from "@/companies/opinions";
import { PeopleAnswer } from "@/companies/people-prompt";
import { ShortlistAnswer } from "@/companies/prompt";
import { DomainsAnswer, ResearchAnswer } from "@/companies/research-prompt";
import { MessageAnswer } from "@/contacts/message";
import { ContactAnswer } from "@/contacts/prompt";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { FitAnswer } from "@/fit/prompt";
import { MustWait } from "@/lib/must-wait";
import { MailAnswer } from "@/mail/prompt";
import { ResumeAnswer } from "@/profile/import";
import { SearchAnswer } from "@/search/suggest";
import { askClaudeApi, claudeSchema, listClaudeModels } from "./anthropic";
import { askAI } from "./ask";
import { listModels, type Fetcher } from "./openai";
import { costOf, isClaudeApi, pricesOf } from "./prices";

let db: AppDb;
const claude = { id: "claude-api", name: "Claude API", baseUrl: "https://api.anthropic.com/v1", apiKey: "test-key-1234" };
const openai = { id: "openai-api", name: "OpenAI API", baseUrl: "https://api.openai.com/v1", apiKey: "test-key-5678" };
const Score = z.object({ score: z.number().int().min(0).max(100), reason: z.string() });
const question = { task: "fit" as const, purpose: "fit", system: "You score fit.", prompt: "Job: … Candidate: …", schema: Score, model: "claude-sonnet-4-6" };
const GOOD = '{"score": 72, "reason": "Python matches"}';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const usage = { input_tokens: 1000, cache_read_input_tokens: 2000, cache_creation_input_tokens: 400, output_tokens: 100 };
const reply = (text: string, more: Record<string, unknown> = {}) => json({ model: "claude-sonnet-4-6", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text }], usage, ...more });
const refused = (status: number, message: string, details?: unknown, headers?: Record<string, string>) => json({ type: "error", error: { type: "x", message, details } }, status, headers);
const fakeFetch = (...replies: Response[]) => {
  const fn = vi.fn<Fetcher>();
  for (const r of replies) fn.mockResolvedValueOnce(r);
  return fn;
};
const sent = (fn: ReturnType<typeof fakeFetch>, call = 0) => JSON.parse(String(fn.mock.calls[call][1]?.body)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ask = { system: "s", prompt: "p", jsonSchema: jsonSchemaOf(Score), model: "claude-sonnet-4-6" };

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "aiProviders", [claude, openai]);
  setSetting(db, "taskProviders", { fit: "claude-api", contact: "claude-api" });
});

describe("Claude by API key", () => {
  it("sends the key, our instructions, the shape and the effort, and records a price worked out from the tokens", async () => {
    const fetcher = fakeFetch(reply(GOOD));
    expect(await askAI(db, { ...question, effort: "low" }, undefined, { fetcher })).toEqual({ score: 72, reason: "Python matches" });
    expect(fetcher.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages");
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ "x-api-key": "test-key-1234", "anthropic-version": "2026-10-21" });
    const body = sent(fetcher);
    expect(body).toMatchObject({ model: "claude-sonnet-4-6", messages: [{ role: "user", content: "Job: … Candidate: …" }], output_config: { effort: "low", format: { type: "json_schema" } } });
    expect(body.system[0].text).toBe("You score fit.");
    expect(body.tools).toBeUndefined();
    const call = db.select().from(claudeCalls).get()!;
    expect(call).toMatchObject({ provider: "claude-api", inputTokens: 1000, cacheReadTokens: 2000, cacheWriteTokens: 400, outputTokens: 100, ok: true });
    // 1000 × $3 + 2000 × $0.30 + 400 × $3.75 + 100 × $15, a million.
    expect(call.costUsd).toBeCloseTo(0.0066, 6);
  });

  it("counts against the daily cap", async () => {
    setSetting(db, "dailyCapUsd", 0.005);
    const fetcher = fakeFetch(reply(GOOD), reply(GOOD));
    await askAI(db, question, undefined, { fetcher });
    await expect(askAI(db, question, undefined, { fetcher })).rejects.toThrow(MustWait);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("searches the web with that tool alone, goes on after a pause, reads the last text and adds the searches' price", async () => {
    const paused = [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Acme" } }];
    const fetcher = fakeFetch(
      json({ stop_reason: "pause_turn", content: paused, usage: { ...usage, server_tool_use: { web_search_requests: 2 } } }),
      reply(GOOD, { content: [{ type: "text", text: "Let me look." }, { type: "text", text: GOOD }], usage: { ...usage, server_tool_use: { web_search_requests: 1 } } }),
    );
    expect(await askAI(db, { ...question, task: "contact", webSearch: true }, undefined, { fetcher })).toMatchObject({ score: 72 });
    expect(sent(fetcher).tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 8 }]);
    expect(sent(fetcher, 1).messages).toEqual([{ role: "user", content: question.prompt }, { role: "assistant", content: paused }]);
    expect(db.select().from(claudeCalls).get()!.costUsd).toBeCloseTo(2 * 0.0066 + 0.03, 6);
  });

  it("asks once more when a limit the API can't enforce is broken, but never repeats a web search", async () => {
    const fetcher = fakeFetch(reply('{"score": 400, "reason": "x"}'), reply(GOOD));
    expect(await askAI(db, question, undefined, { fetcher })).toMatchObject({ score: 72 });
    expect(sent(fetcher, 1).messages).toHaveLength(3);
    const searching = fakeFetch(reply('{"score": 400, "reason": "x"}'));
    await expect(askAI(db, { ...question, task: "contact", webSearch: true }, undefined, { fetcher: searching })).rejects.toThrow(/expected shape/);
    expect(searching).toHaveBeenCalledTimes(1);
  });

  it("waits when the limit is hit, for as long as it says", async () => {
    const r = await askClaudeApi(claude, ask, fakeFetch(refused(429, "Too many", undefined, { "retry-after": "60" })));
    expect(r.failure).toMatch(/rate limit/);
    expect(r.limited!.until!.getTime() - Date.now()).toBeGreaterThan(50_000);
    await expect(askAI(db, question, undefined, { fetcher: fakeFetch(refused(429, "Too many")) })).rejects.toThrow(MustWait);
  });

  it("says plainly what's wrong with the key or the account", async () => {
    expect((await askClaudeApi(claude, ask, fakeFetch(refused(401, "invalid x-api-key")))).failure).toMatch(/key was refused/);
    expect((await askClaudeApi(claude, ask, fakeFetch(refused(402, "low balance")))).failure).toMatch(/out of credits/);
    const spend = await askClaudeApi(claude, ask, fakeFetch(refused(429, "limit", { error_code: "enforced_spend_limit_reached" })));
    expect(spend).toMatchObject({ failure: expect.stringMatching(/spend limit/) });
    expect(spend.limited).toBeUndefined();
  });

  it("tries again when Claude is busy, then gives up", async () => {
    expect((await askClaudeApi(claude, ask, fakeFetch(refused(529, "Overloaded"), reply(GOOD)), [0, 0])).answer).toMatchObject({ score: 72 });
    const busy = fakeFetch(refused(529, "Overloaded"), refused(529, "Overloaded"), refused(529, "Overloaded"));
    expect((await askClaudeApi(claude, ask, busy, [0, 0])).failure).toBe("Overloaded");
  });

  it("never takes a cut-off, declined or misshapen reply as an answer, and still counts its price", async () => {
    for (const [stop_reason, says] of [["max_tokens", /cut off/], ["refusal", /declined/], ["schema_enforcement_failed", /shape/], ["pause_turn", /stopped early/]] as const) {
      const r = await askClaudeApi(claude, ask, vi.fn<Fetcher>(async () => reply(GOOD, { stop_reason })));
      expect(r.failure).toMatch(says);
      expect(r.answer).toBeUndefined();
      expect(r.usage.costUsd).toBeGreaterThan(0);
    }
  });

  it("lists the models the key can use, with their prices", async () => {
    const fetcher = fakeFetch(json({ data: [{ id: "claude-haiku-5-5", max_input_tokens: 1_000_000 }, { id: "claude-sonnet-4-6" }, { id: "claude-new-9" }] }));
    const models = await listClaudeModels(claude, fetcher);
    expect(models.map((m) => m.id)).toEqual(["claude-sonnet-4-6", "claude-haiku-5-5"]);
    expect(models[0]).toMatchObject({ name: "Sonnet 4.6", inPerM: 3, outPerM: 15, efforts: ["low", "medium", "high", "max"] });
    await expect(listClaudeModels(claude, fakeFetch(refused(401, "invalid x-api-key")))).rejects.toThrow(/key was refused/);
  });
});

describe("the shape Claude's API takes", () => {
  const shapes = { FitAnswer, DraftAnswer, TailoredAnswer, FixAnswer, FillAnswer, FindAnswer, OpinionsAnswer, PeopleAnswer, ShortlistAnswer, DomainsAnswer, ResearchAnswer, MessageAnswer, ContactAnswer, MailAnswer, ResumeAnswer, SearchAnswer };
  const allowed = ["type", "description", "title", "enum", "const", "required", "properties", "additionalProperties", "items", "anyOf", "allOf", "$ref", "$defs", "definitions"];

  it.each(Object.entries(shapes))("%s keeps every field and has no keyword it refuses", (_, shape) => {
    const before = jsonSchemaOf(shape);
    const after = claudeSchema(before);
    const fields = (s: unknown): string[] => (Array.isArray(s) ? s.flatMap(fields) : s && typeof s === "object" ? Object.entries(s).flatMap(([k, v]) => (k === "properties" ? [...Object.keys(v as object), ...Object.values(v as object).flatMap(fields)] : fields(v))) : []);
    expect(fields(after)).toEqual(fields(before));
    const check = (s: Record<string, unknown>) => {
      expect(Object.keys(s).filter((k) => !allowed.includes(k))).toEqual([]);
      if (s.anyOf) expect(s.type ?? s.properties).toBeUndefined();
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        expect(Object.keys((s.properties as object) ?? {}).length).toBeGreaterThan(0);
      }
      const below = [s.items, ...((s.anyOf as unknown[]) ?? []), ...((s.allOf as unknown[]) ?? []), ...["properties", "$defs", "definitions"].flatMap((k) => Object.values((s[k] as object) ?? {}))];
      for (const b of below) if (b && typeof b === "object") check(b as Record<string, unknown>);
    };
    check(after);
  });

  it("says the limits in words instead", () => {
    const props = claudeSchema(jsonSchemaOf(Score)).properties as Record<string, unknown>;
    expect(props.score).toEqual({ type: "integer", description: "(minimum: 0, maximum: 100)" });
  });
});

describe("OpenAI by API key", () => {
  it("sets the effort OpenAI's way and works out the price", async () => {
    setSetting(db, "taskProviders", { fit: "openai-api" });
    const chat = json({ model: "gpt-6.2-sol", choices: [{ message: { content: GOOD } }], usage: { prompt_tokens: 3000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 1000, cache_write_tokens: 400 } } });
    const fetcher = fakeFetch(chat);
    await askAI(db, { ...question, model: "gpt-6.2-sol", effort: "low" }, undefined, { fetcher });
    expect(sent(fetcher)).toMatchObject({ reasoning_effort: "low" });
    expect(sent(fetcher).reasoning).toBeUndefined();
    const call = db.select().from(claudeCalls).get()!;
    expect(call).toMatchObject({ inputTokens: 1600, cacheReadTokens: 1000, cacheWriteTokens: 400 });
    // 1600 × $2 + 1000 × $0.10 + 400 × $2.50 + 100 × $10, a million.
    expect(call.costUsd).toBeCloseTo(0.0053, 6);
  });

  it("doesn't wait for an empty balance to fill itself", async () => {
    setSetting(db, "taskProviders", { fit: "openai-api" });
    const empty = json({ error: { message: "You exceeded your current quota", code: "insufficient_quota" } }, 429);
    await expect(askAI(db, { ...question, model: "gpt-6-luna" }, undefined, { fetcher: fakeFetch(empty) })).rejects.toThrow(/out of credits/);
  });

  it("lists only text models it knows the price of, and can't search the web here", async () => {
    const models = await listModels(openai, fakeFetch(json({ data: [{ id: "gpt-6-luna" }, { id: "whisper-1" }, { id: "gpt-6.2-sol" }] })));
    expect(models.map((m) => m.id)).toEqual(["gpt-6.2-sol", "gpt-6-luna"]);
    await expect(listModels(openai, fakeFetch(json({}, 401)))).rejects.toThrow(/key was refused/);
    await expect(askAI(db, { ...question, provider: "openai-api", webSearch: true })).rejects.toThrow(/can't search the web/);
  });
});

describe("prices", () => {
  const tokens = (n: number) => ({ inputTokens: n, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 });

  it("charges Haiku's higher price past 100,000 tokens, and an unknown model the dearest", () => {
    const list = pricesOf(claude)!;
    expect(costOf(list, "claude-haiku-5-5", tokens(100_000))).toBeCloseTo(0.01, 6);
    expect(costOf(list, "claude-haiku-5-5", tokens(200_000))).toBeCloseTo(0.1, 6);
    expect(costOf(list, "claude-new-9", tokens(1_000_000))).toBeCloseTo(8, 6);
  });

  it("knows Anthropic's API by its host, not by a name inside another address", () => {
    expect(isClaudeApi({ baseUrl: "https://api.anthropic.com/v1/" })).toBe(true);
    expect(isClaudeApi({ baseUrl: "https://example.com/api.anthropic.com" })).toBe(false);
    expect(pricesOf({ baseUrl: "http://localhost:11434/v1" })).toBeNull();
  });
});
