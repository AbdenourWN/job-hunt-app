/**
 * An AI that speaks the OpenAI chat format: OpenRouter (https://openrouter.ai/api/v1), Ollama (http://localhost:11434/v1),
 * LM Studio (http://localhost:1234/v1), Gemini by API key, or any other address. One POST to /chat/completions with our
 * instructions, the question and the answer's shape (response_format json_schema, not strict: the app checks the
 * answer itself). OpenRouter puts the price in usage.cost (credits, 1 credit = $1), OpenAI's own API is priced from
 * its tokens (prices.ts), and the others cost nothing here.
 */
import type { ApiProvider } from "@/db/settings";
import { EFFORTS, isEffort, type ModelInfo } from "./models";
import { costOf, isOpenAiApi, pricesOf } from "./prices";
import { fixNote, noUsage, readJson, type AdapterAsk, type AdapterReply, type Usage } from "./types";

export type Fetcher = typeof fetch;

// A local model on a laptop can take minutes for a batch of jobs.
const TIMEOUT_MS = 10 * 60_000;
// When a limit is hit and the AI doesn't say until when: try again after this.
const LIMIT_RETRY_MS = 15 * 60_000;

const base = (url: string) => url.trim().replace(/\/+$/, "");

function headers(provider: Pick<ApiProvider, "apiKey">): Record<string, string> {
  return { "Content-Type": "application/json", ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}) };
}

/** The request body: our instructions, the question, a second try's correction, and the answer's shape. */
export function chatBody(ask: AdapterAsk, openAi = false): { messages: { role: string; content: string }[]; reasoning?: unknown; [field: string]: unknown } {
  return {
    model: ask.model,
    messages: [
      { role: "system", content: ask.system },
      { role: "user", content: ask.prompt },
      ...(ask.fix ? [{ role: "assistant", content: ask.fix.said }, { role: "user", content: fixNote(ask.fix.why) }] : []),
    ],
    response_format: { type: "json_schema", json_schema: { name: "answer", strict: false, schema: ask.jsonSchema } },
    // Only sent for a model whose list entry names effort levels: OpenAI's way, or OpenRouter's, whose thinking stays out of the answer.
    ...(!ask.effort ? {} : openAi ? { reasoning_effort: ask.effort } : { reasoning: { effort: ask.effort, exclude: true } }),
  };
}

/** The tokens and price in a chat reply; zeros for what it doesn't say. */
export function chatUsage(json: Record<string, unknown> | null, asked: string): Usage {
  const usage = (json?.usage ?? {}) as Record<string, unknown>;
  const details = (usage.prompt_tokens_details ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const cached = n(details.cached_tokens);
  const written = n(details.cache_write_tokens);
  return {
    model: typeof json?.model === "string" && json.model ? json.model : asked,
    inputTokens: Math.max(0, n(usage.prompt_tokens) - cached - written),
    cacheReadTokens: cached,
    cacheWriteTokens: written,
    outputTokens: n(usage.completion_tokens),
    costUsd: n(usage.cost),
  };
}

/** When to try again after a 429: Retry-After in seconds or as a date, else LIMIT_RETRY_MS. */
function retryAt(res: Response): Date {
  const after = res.headers.get("retry-after");
  const seconds = after ? Number(after) : NaN;
  if (Number.isFinite(seconds)) return new Date(Date.now() + seconds * 1000);
  const at = after ? Date.parse(after) : NaN;
  return Number.isFinite(at) ? new Date(at) : new Date(Date.now() + LIMIT_RETRY_MS);
}

/** The error message an OpenAI-style API put in its body, if any. */
function errorOf(json: Record<string, unknown> | null): string | null {
  const err = json?.error;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string") return (err as { message: string }).message;
  return null;
}

/** Asks one question. Never throws: a failure comes back in the reply. */
export async function askOpenAi(provider: ApiProvider, ask: AdapterAsk, fetcher: Fetcher = fetch): Promise<AdapterReply> {
  const started = Date.now();
  const done = (part: Partial<AdapterReply>): AdapterReply => ({ answer: undefined, text: "", usage: noUsage(ask.model), durationMs: Date.now() - started, failure: null, ...part });
  let res: Response;
  try {
    res = await fetcher(`${base(provider.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: headers(provider),
      body: JSON.stringify(chatBody(ask, isOpenAiApi(provider))),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const why = err instanceof Error && err.name === "TimeoutError" ? "no answer within 10 minutes" : `couldn't reach ${base(provider.baseUrl)} (${err instanceof Error ? err.message : String(err)})`;
    return done({ failure: why });
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const usage = chatUsage(json, ask.model);
  const prices = pricesOf(provider);
  if (prices) usage.costUsd = costOf(prices, ask.model, usage);
  if (!res.ok) {
    const said = errorOf(json) ?? `HTTP ${res.status}`;
    // OpenAI answers 429 to an empty balance too, and waiting doesn't fill it.
    if (res.status === 402 || (json?.error as { code?: unknown } | undefined)?.code === "insufficient_quota") return done({ usage, failure: `out of credits: ${said}` });
    if (res.status === 429) return done({ usage, failure: `rate or usage limit: ${said}`, limited: { until: retryAt(res) } });
    if (res.status === 401 || res.status === 403) return done({ usage, failure: `the key was refused: ${said}` });
    return done({ usage, failure: said });
  }
  const choice = Array.isArray(json?.choices) ? (json.choices[0] as Record<string, unknown> | undefined) : undefined;
  const content = (choice?.message as { content?: unknown } | undefined)?.content;
  const text = typeof content === "string" ? content : "";
  if (!text) return done({ usage, failure: errorOf(json) ?? "the answer was empty" });
  return done({ usage, text, answer: readJson(text) });
}

/** A price per token as the list writes it ("0.000002"), in dollars per million tokens; null when missing. */
function perMillion(v: unknown): number | null {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 1000) / 1000 : null;
}

/**
 * The models an address offers, with names, prices, context and effort levels when the list has them (OpenRouter's
 * does; Ollama's and LM Studio's only have ids). OpenRouter's list is narrowed to those that can answer in a set shape,
 * and OpenAI's, which also names its image and sound models, to the text models the app knows the price of.
 */
export async function listModels(provider: Pick<ApiProvider, "baseUrl" | "apiKey">, fetcher: Fetcher = fetch): Promise<ModelInfo[]> {
  const res = await fetcher(`${base(provider.baseUrl)}/models`, { headers: headers(provider), signal: AbortSignal.timeout(10_000) });
  if (res.status === 401 || res.status === 403) throw new Error(`the key was refused (HTTP ${res.status})`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  type Entry = { id?: unknown; name?: unknown; context_length?: unknown; supported_parameters?: unknown; pricing?: { prompt?: unknown; completion?: unknown }; reasoning?: { supported_efforts?: unknown; default_effort?: unknown } };
  const json = (await res.json()) as { data?: Entry[] };
  const prices = pricesOf(provider);
  if (prices) {
    const offered = new Set((json.data ?? []).map((m) => m.id));
    return Object.entries(prices)
      .filter(([id]) => offered.has(id))
      .map(([id, p]) => ({ id, name: null, free: false, inPerM: p.in, outPerM: p.out, context: null, efforts: [...EFFORTS], defaultEffort: null }));
  }
  return (json.data ?? [])
    .filter((m) => !Array.isArray(m.supported_parameters) || m.supported_parameters.includes("structured_outputs") || m.supported_parameters.includes("response_format"))
    .filter((m): m is Entry & { id: string } => typeof m.id === "string" && m.id.length > 0)
    .map((m) => {
      const inPerM = perMillion(m.pricing?.prompt);
      const outPerM = perMillion(m.pricing?.completion);
      const efforts = Array.isArray(m.reasoning?.supported_efforts) ? EFFORTS.filter((e) => (m.reasoning!.supported_efforts as unknown[]).includes(e)) : [];
      return {
        id: m.id,
        name: typeof m.name === "string" && m.name ? m.name : null,
        free: inPerM === 0 && outPerM === 0,
        inPerM,
        outPerM,
        context: typeof m.context_length === "number" ? m.context_length : null,
        efforts,
        defaultEffort: efforts.length && isEffort(m.reasoning?.default_effort) ? m.reasoning.default_effort : null,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}
