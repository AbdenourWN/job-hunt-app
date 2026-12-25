/**
 * The Claude Code adapter: one `claude -p` run with our instructions, no tools, nothing attached and the answer's
 * exact shape. The one exception is a web search request (the contact search, "What people say"): still no other
 * tool, so it can read search results but can't open, run or change anything. askAI (src/ai/ask.ts) calls it.
 */
import { z } from "zod";
import type { AdapterAsk, AdapterReply, Usage } from "@/ai/types";
import { runClaude, type ClaudeRunner, type CliReply } from "./cli";
import { isLimitMessage, limitResetAt } from "./limits";

/** The answer shape as JSON Schema draft 7, without its "$schema" tag: claude's checker refuses the newer drafts. */
export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const json: Record<string, unknown> = z.toJSONSchema(schema, { target: "draft-7" });
  delete json.$schema;
  return json;
}

// Web search turns: the prompt allows 6 searches; the rest is room for the answer.
const SEARCH_TURNS = 12;

/** The claude arguments: our instructions, no tools (or web search alone), no skills, no connected services, no saved session, our answer shape. */
export function claudeArgs(ask: Pick<AdapterAsk, "system" | "jsonSchema" | "model" | "effort" | "webSearch">): string[] {
  return [
    "-p",
    ...["--output-format", "json"],
    ...["--model", ask.model],
    ...["--system-prompt", ask.system],
    ...(ask.webSearch ? ["--tools", "WebSearch", "--allowedTools", "WebSearch", "--max-turns", String(SEARCH_TURNS)] : ["--tools", ""]),
    "--disable-slash-commands",
    "--strict-mcp-config",
    ...["--setting-sources", "project,local"],
    "--no-session-persistence",
    ...["--json-schema", JSON.stringify(ask.jsonSchema)],
    ...(ask.effort ? ["--effort", ask.effort] : []),
  ];
}

/** The tokens, cost and model in claude's JSON reply; zeros for what it doesn't say. */
export function usageOf(json: Record<string, unknown> | null, asked: string): Usage {
  const usage = (json?.usage ?? {}) as Record<string, unknown>;
  const n = (value: unknown) => (typeof value === "number" ? value : 0);
  const models = Object.keys((json?.modelUsage ?? {}) as object);
  return {
    model: models.find((m) => m.includes(asked)) ?? models[0] ?? asked,
    inputTokens: n(usage.input_tokens),
    cacheReadTokens: n(usage.cache_read_input_tokens),
    cacheWriteTokens: n(usage.cache_creation_input_tokens),
    outputTokens: n(usage.output_tokens),
    costUsd: n(json?.total_cost_usd),
  };
}

/** Why the reply is not an answer, or null when it is one. */
function failureOf(reply: CliReply): string | null {
  if (!reply.json) return reply.output || `claude stopped with code ${reply.code} and printed nothing`;
  const { is_error, subtype, result } = reply.json;
  if (is_error === true || (typeof subtype === "string" && subtype !== "success")) return String(result ?? subtype ?? "claude reported an error");
  return null;
}

/** The answer: claude's structured output, or else its text read as JSON. */
function answerOf(json: Record<string, unknown>): unknown {
  if (json.structured_output !== undefined) return json.structured_output;
  try {
    return JSON.parse(String(json.result ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
  } catch {
    return undefined;
  }
}

/** Asks Claude Code one question. Never throws: a failure comes back in the reply. */
export async function askClaudeCli(ask: AdapterAsk, runner: ClaudeRunner = runClaude): Promise<AdapterReply> {
  const reply = await runner(claudeArgs(ask), ask.prompt);
  const usage = usageOf(reply.json, ask.model);
  const failure = failureOf(reply);
  if (failure) return { answer: undefined, text: "", usage, durationMs: reply.durationMs, failure, ...(isLimitMessage(failure) ? { limited: { until: limitResetAt(failure) } } : {}) };
  const answer = answerOf(reply.json!);
  return { answer, text: JSON.stringify(answer ?? null), usage, durationMs: reply.durationMs, failure: null };
}
