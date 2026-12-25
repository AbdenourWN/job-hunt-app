/**
 * Claude by API key: Anthropic's Messages API, without the claude program. One question with our instructions and the
 * answer's exact shape (output_config.format), or the same with web search and no other tool. The instructions are
 * cached for 5 minutes, so a run of similar requests pays for them once. The reply has no price: it's worked out from
 * the tokens (prices.ts). A Claude plan's login never goes through here: that works only in Claude Code.
 */
import type { ApiProvider } from "@/db/settings";
import { CLAUDE_MODELS, type ModelInfo } from "./models";
import type { Fetcher } from "./openai";
import { costOf, pricesOf, SEARCH_USD } from "./prices";
import { fixNote, readJson, type AdapterAsk, type AdapterReply, type Usage } from "./types";

type Json = Record<string, unknown>;

// Node gives up on a reply that hasn't started after 5 minutes, and without streaming it starts when it's done.
const TIMEOUT_MS = 5 * 60_000;
// Room for the thinking and the answer, small enough to finish within that time.
const MAX_TOKENS = 16_000;
// The prompts allow 6 searches. A long search turn can pause: the app sends it back to go on, this many times.
const MAX_SEARCHES = 8;
const MAX_RESUMES = 4;
const LIMIT_RETRY_MS = 15 * 60_000;
// Busy (529) and server errors pass quickly: two more tries.
const RETRY_AFTER_MS = [2_000, 8_000];

const base = (url: string) => url.trim().replace(/\/+$/, "");
const headers = (p: Pick<ApiProvider, "apiKey">): Record<string, string> => ({ "Content-Type": "application/json", "x-api-key": p.apiKey ?? "", "anthropic-version": "2026-10-21" });

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const KEPT = ["type", "description", "title", "enum", "const", "required", "$ref"];
const LIMITS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "pattern", "format", "minItems", "maxItems"];
// The bounds zod writes for any whole number: no news to the AI.
const isNoise = (key: string, v: unknown) => /imum$/i.test(key) && Math.abs(Number(v)) >= Number.MAX_SAFE_INTEGER;

/** The answer's shape as Claude's API takes it. It refuses limits such as "maximum", so those are said in words: the app checks them itself. */
export function claudeSchema(schema: Json): Json {
  const out: Json = {};
  const said: string[] = [];
  const each = (v: unknown) => (isObject(v) ? claudeSchema(v) : v);
  for (const [key, v] of Object.entries(schema)) {
    if (KEPT.includes(key)) out[key] = v;
    else if (LIMITS.includes(key)) {
      if (!isNoise(key, v)) said.push(`${key}: ${String(v)}`);
    } else if (key === "items") out.items = each(v);
    else if ((key === "anyOf" || key === "oneOf") && Array.isArray(v)) out.anyOf = v.map(each);
    else if (key === "allOf" && Array.isArray(v)) out.allOf = v.map(each);
    else if (["properties", "$defs", "definitions"].includes(key) && isObject(v)) out[key] = Object.fromEntries(Object.entries(v).map(([k, s]) => [k, each(s)]));
  }
  if (out.type === "object") out.additionalProperties = false;
  if (said.length) out.description = [out.description, `(${said.join(", ")})`].filter(Boolean).join(" ");
  return out;
}

/** The request: our instructions (cached), the question, a second try's correction, and the answer's shape. */
export function claudeBody(ask: AdapterAsk) {
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: ask.prompt }];
  if (ask.fix) messages.push({ role: "assistant", content: ask.fix.said }, { role: "user", content: fixNote(ask.fix.why) });
  return {
    model: ask.model,
    max_tokens: MAX_TOKENS,
    system: [{ type: "text", text: ask.system, cache_control: { type: "ephemeral" } }],
    messages,
    thinking: { type: "adaptive" },
    output_config: { format: { type: "json_schema", schema: claudeSchema(ask.jsonSchema) }, ...(ask.effort ? { effort: ask.effort } : {}) },
    ...(ask.webSearch ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES }] } : {}),
  };
}

/** This reply's tokens and price, searches included, added to what the question used before. */
function addUsage(before: Usage, json: Json | null, provider: ApiProvider): Usage {
  const u = isObject(json?.usage) ? json.usage : {};
  const now = { inputTokens: count(u.input_tokens), cacheReadTokens: count(u.cache_read_input_tokens), cacheWriteTokens: count(u.cache_creation_input_tokens), outputTokens: count(u.output_tokens) };
  const searches = isObject(u.server_tool_use) ? count(u.server_tool_use.web_search_requests) : 0;
  return {
    model: before.model,
    inputTokens: before.inputTokens + now.inputTokens,
    cacheReadTokens: before.cacheReadTokens + now.cacheReadTokens,
    cacheWriteTokens: before.cacheWriteTokens + now.cacheWriteTokens,
    outputTokens: before.outputTokens + now.outputTokens,
    costUsd: before.costUsd + costOf(pricesOf(provider) ?? {}, before.model, now) + searches * SEARCH_USD,
  };
}

/** Why the API refused, worded for you; `limited` when waiting helps. */
function refusal(res: Response, json: Json | null): { failure: string; limited?: AdapterReply["limited"] } {
  const err = isObject(json?.error) ? json.error : {};
  const said = typeof err.message === "string" ? err.message : `HTTP ${res.status}`;
  const code = isObject(err.details) ? err.details.error_code : undefined;
  if (res.status === 401 || res.status === 403) return { failure: `the key was refused: ${said}` };
  if (res.status === 402) return { failure: `out of credits: ${said}` };
  if (code === "enforced_spend_limit_reached") return { failure: `your Claude Console account reached its spend limit: ${said}` };
  if (res.status === 429) {
    const after = res.headers.get("retry-after");
    const seconds = after === null ? NaN : Number(after);
    return { failure: `rate limit: ${said}`, limited: { until: new Date(Date.now() + (Number.isFinite(seconds) ? seconds * 1000 : LIMIT_RETRY_MS)) } };
  }
  return { failure: said };
}

/** Why a reply that came through isn't an answer, or null when it is one. */
function stopped(json: Json | null): string | null {
  const why = isObject(json?.stop_details) ? json.stop_details.explanation : null;
  switch (json?.stop_reason) {
    case "end_turn":
      return null;
    case "max_tokens":
      return "the answer was cut off at its length limit: a lower effort leaves it more room";
    case "refusal":
      return `Claude declined to answer${typeof why === "string" && why ? `: ${why}` : ""}`;
    case "schema_enforcement_failed":
      return "the answer didn't match the shape asked: try again";
    default:
      return `it stopped early (${String(json?.stop_reason ?? "no reason given")})`;
  }
}

/** Asks one question. Never throws: a failure comes back in the reply. */
export async function askClaudeApi(provider: ApiProvider, ask: AdapterAsk, fetcher: Fetcher = fetch, waits: readonly number[] = RETRY_AFTER_MS): Promise<AdapterReply> {
  const started = Date.now();
  let usage: Usage = { model: ask.model, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, costUsd: 0 };
  const done = (part: Partial<AdapterReply>): AdapterReply => ({ answer: undefined, text: "", usage, durationMs: Date.now() - started, failure: null, ...part });
  const body = claudeBody(ask);
  let tries = 0;
  let resumes = 0;
  for (;;) {
    let res: Response;
    try {
      res = await fetcher(`${base(provider.baseUrl)}/messages`, { method: "POST", headers: headers(provider), body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") return done({ failure: "no answer within 5 minutes" });
      return done({ failure: `couldn't reach Claude's API (${err instanceof Error ? err.message : String(err)})` });
    }
    const json = (await res.json().catch(() => null)) as Json | null;
    if (!res.ok) {
      if (res.status >= 500 && tries < waits.length) {
        await new Promise((r) => setTimeout(r, waits[tries++]));
        continue;
      }
      return done(refusal(res, json));
    }
    usage = addUsage(usage, json, provider);
    if (json?.stop_reason === "pause_turn" && resumes++ < MAX_RESUMES) {
      body.messages.push({ role: "assistant", content: json.content });
      continue;
    }
    const failure = stopped(json);
    if (failure) return done({ failure });
    // With searches, text can come before the answer: the last piece is it.
    const texts = (Array.isArray(json?.content) ? json.content : []).flatMap((b) => (isObject(b) && b.type === "text" && typeof b.text === "string" ? [b.text] : []));
    const text = texts.at(-1);
    return text ? done({ text, answer: readJson(text) }) : done({ failure: "the answer was empty" });
  }
}

/** The Claude models this key can use, of those the app knows, strongest first. Free to ask, so it's also the check of the key. */
export async function listClaudeModels(provider: Pick<ApiProvider, "baseUrl" | "apiKey">, fetcher: Fetcher = fetch): Promise<ModelInfo[]> {
  const res = await fetcher(`${base(provider.baseUrl)}/models?limit=1000`, { headers: headers(provider), signal: AbortSignal.timeout(10_000) });
  const json = (await res.json().catch(() => null)) as Json | null;
  if (!res.ok) throw new Error(refusal(res, json).failure);
  const offered = (Array.isArray(json?.data) ? json.data : []).filter(isObject);
  const prices = pricesOf(provider) ?? {};
  return CLAUDE_MODELS.flatMap((known) => {
    const m = offered.find((x) => x.id === known.id);
    const price = prices[known.id];
    if (!m || !price) return [];
    return [{ id: known.id, name: known.label, free: false, inPerM: price.in, outPerM: price.out, context: count(m.max_input_tokens) || null, efforts: [...known.efforts], defaultEffort: known.defaultEffort }];
  });
}
