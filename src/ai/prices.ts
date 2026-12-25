/**
 * What Claude's and OpenAI's own APIs charge. Neither says a request's price in its reply, so the app works it out from
 * the tokens and the daily cap counts it. Dollars per million tokens, from their pricing pages (read 2026-12-25):
 * https://platform.claude.com/docs/en/about-claude/pricing and https://developers.openai.com/api/docs/pricing
 */
import type { ApiProvider } from "@/db/settings";
import type { Usage } from "./types";

interface Rates {
  in: number;
  /** Tokens read from the cache, and written to it. */
  read: number;
  write: number;
  out: number;
}
export interface Price extends Rates {
  /** The prices of a request whose whole prompt is longer than `over` tokens. */
  long?: Rates & { over: number };
}

const CLAUDE: Record<string, Price> = {
  "claude-fable-5-2": { in: 8, read: 0.2, write: 10, out: 40 },
  "claude-opus-5-6": { in: 4, read: 0.2, write: 5, out: 20 },
  "claude-opus-5-5": { in: 4, read: 0.2, write: 5, out: 20 },
  "claude-sonnet-5-6": { in: 2, read: 0.1, write: 2.5, out: 10 },
  "claude-sonnet-5-5": { in: 2, read: 0.1, write: 2.5, out: 10 },
  "claude-sonnet-4-6": { in: 3, read: 0.3, write: 3.75, out: 15 },
  "claude-haiku-5-5": { in: 0.1, read: 0.01, write: 0.125, out: 0.5, long: { over: 100_000, in: 0.5, read: 0.05, write: 0.625, out: 2.5 } },
};

// OpenAI's own rules: writing to the cache costs a quarter more, and long prompts cost double in and half more out.
const gpt = (input: number, read: number, out: number): Price => ({ in: input, read, write: input * 1.25, out, long: { over: 272_000, in: input * 2, read: read * 2, write: input * 2.5, out: out * 1.5 } });
const OPENAI: Record<string, Price> = {
  "gpt-6.3-astra": gpt(8, 0.4, 40),
  "gpt-6.2-astra": gpt(8, 0.4, 40),
  "gpt-6.2-sol": gpt(2, 0.1, 10),
  "gpt-6.1-sol": gpt(2, 0.1, 10),
  "gpt-6.1-terra": gpt(1, 0.05, 5),
  "gpt-6-astra": gpt(10, 1, 50),
  "gpt-6-sol": gpt(2, 0.2, 10),
  "gpt-6-luna": gpt(0.1, 0.01, 0.5),
};

/** One web search on Claude's API. */
export const SEARCH_USD = 0.01;

const hostOf = (p: Pick<ApiProvider, "baseUrl">) => {
  try {
    return new URL(p.baseUrl).hostname;
  } catch {
    return "";
  }
};

/** Anthropic's own API, by key: the one added AI that can search the web here. */
export const isClaudeApi = (p: Pick<ApiProvider, "baseUrl">) => hostOf(p) === "api.anthropic.com";
export const isOpenAiApi = (p: Pick<ApiProvider, "baseUrl">) => hostOf(p) === "api.openai.com";

/** The price list of an API that doesn't state prices itself, or null for the others. */
export const pricesOf = (p: Pick<ApiProvider, "baseUrl">): Record<string, Price> | null => (isClaudeApi(p) ? CLAUDE : isOpenAiApi(p) ? OPENAI : null);

/** What these tokens cost. A model missing from the list counts at the dearest price in it, so the daily cap doesn't count too little. */
export function costOf(list: Record<string, Price>, model: string, u: Omit<Usage, "model" | "costUsd">): number {
  const price = list[model] ?? Object.values(list).reduce((a, b) => (b.out > a.out ? b : a));
  const prompt = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  const p = price.long && prompt > price.long.over ? price.long : price;
  return (u.inputTokens * p.in + u.cacheReadTokens * p.read + u.cacheWriteTokens * p.write + u.outputTokens * p.out) / 1e6;
}
