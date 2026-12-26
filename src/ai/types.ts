/** What every AI adapter (Claude Code, Codex, Antigravity, an OpenAI-style API) takes and gives back, so askAI treats them alike. */
import type { Effort } from "./models";

export interface Usage {
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  /** Dollars, when the AI says: Claude (at API prices) and OpenRouter. 0 otherwise. */
  costUsd: number;
}

export interface AdapterAsk {
  system: string;
  prompt: string;
  /** The answer's shape as JSON Schema draft 7 (jsonSchemaOf). */
  jsonSchema: Record<string, unknown>;
  model: string;
  effort?: Effort;
  webSearch?: boolean;
  /** A second try: what came back the first time and why it was refused. */
  fix?: { said: string; why: string };
}

export interface AdapterReply {
  /** The answer read as JSON, or undefined when there was none to read. */
  answer: unknown;
  /** The answer's text as it came, for a second try. */
  text: string;
  usage: Usage;
  durationMs: number;
  /** Why there is no answer, or null. */
  failure: string | null;
  /** Set when a usage or rate limit stopped it: when to try again, if the AI said. */
  limited?: { until: Date | null };
}

export const noUsage = (model: string): Usage => ({ model, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, costUsd: 0 });

/** An answer's text read as JSON: the whole text, or the text inside a ```json fence. */
export function readJson(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return undefined;
  }
}

/** Everything in one text, for a program that keeps its own instructions: ours first, the question, and a second try's correction. */
export const wholePrompt = (ask: AdapterAsk): string =>
  [`Instructions:\n${ask.system}`, `Question:\n${ask.prompt}`, ...(ask.fix ? [`Your first answer:\n${ask.fix.said}`, fixNote(ask.fix.why)] : [])].join("\n\n");

/** The words that tell the AI its first answer was refused, for a second try. */
export const fixNote = (why: string) => `Your answer did not match the required JSON shape: ${why}\nReply again with only the JSON object, in exactly that shape.`;
