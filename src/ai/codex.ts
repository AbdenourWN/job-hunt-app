/**
 * Codex CLI (OpenAI), signed in with a ChatGPT plan or an API key: `codex exec -` with the question on stdin, in an
 * empty folder, read-only, its command tool switched off, no saved session, and the answer's shape in a file (--output-schema). The final answer
 * is written to another file (-o); the JSON events on stdout (--json) carry the tokens. Codex reports no price.
 * Codex has no option to replace its own instructions, so ours lead the question. It answers no web search here.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runnerFor, type ClaudeRunner } from "@/claude/cli";
import { strictSchema } from "./strict";
import { fixNote, noUsage, readJson, type AdapterAsk, type AdapterReply, type Usage } from "./types";

const BIN = process.env.CODEX_BIN ?? (process.platform === "win32" ? "codex.cmd" : "codex");
export const runCodex: ClaudeRunner = runnerFor(BIN, "codex", { shell: process.platform === "win32" && !process.env.CODEX_BIN });

// What Codex says when a plan's limit or a rate limit stops it. Its docs don't give the words: these are the usual ones.
const LIMIT = /usage limit|rate.?limit|quota|too many requests|\b429\b/i;

export function codexArgs(ask: Pick<AdapterAsk, "model">, schemaFile: string, answerFile: string): string[] {
  return [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "--ephemeral",
    ...["--sandbox", "read-only"],
    // "Enable command execution tools", on by default in Codex's configuration reference: nothing here needs them.
    ...["-c", "features.shell_tool=false"],
    ...["--output-schema", schemaFile],
    ...["-o", answerFile],
    ...(ask.model ? ["-m", ask.model] : []),
    "-",
  ];
}

/** What goes in on stdin: our instructions first, as Codex keeps its own, then the question and a second try's correction. */
export function codexPrompt(ask: AdapterAsk): string {
  return [
    `Instructions:\n${ask.system}`,
    `Question:\n${ask.prompt}`,
    ...(ask.fix ? [`Your first answer:\n${ask.fix.said}`, fixNote(ask.fix.why)] : []),
  ].join("\n\n");
}

/** The JSON events Codex printed, one a line. */
function events(stdout: string): Record<string, unknown>[] {
  return stdout.split(/\r?\n/).flatMap((line) => {
    if (!line.trim().startsWith("{")) return [];
    try {
      return [JSON.parse(line) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
}

/** The tokens of the last finished turn; zeros when Codex didn't say. */
export function codexUsage(stdout: string, asked: string): Usage {
  const turn = events(stdout).filter((e) => e.type === "turn.completed").pop();
  const usage = (turn?.usage ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  const cached = n(usage.cached_input_tokens);
  return { ...noUsage(asked || "codex"), inputTokens: Math.max(0, n(usage.input_tokens) - cached), cacheReadTokens: cached, outputTokens: n(usage.output_tokens) + n(usage.reasoning_output_tokens) };
}

/** Why Codex gave no answer, from its error events, else the end of what it printed. */
function failureOf(stdout: string, output: string, code: number | null): string {
  const said = events(stdout)
    .filter((e) => e.type === "error" || e.type === "turn.failed")
    .map((e) => String(e.message ?? (e.error as { message?: unknown } | undefined)?.message ?? ""))
    .filter(Boolean)
    .pop();
  return said ?? (output.trim() || `codex stopped with code ${code} and printed nothing`);
}

/** Asks one question. Never throws: a failure comes back in the reply. */
export async function askCodex(ask: AdapterAsk, runner: ClaudeRunner = runCodex): Promise<AdapterReply> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-codex-"));
  try {
    const schemaFile = path.join(dir, "schema.json");
    const answerFile = path.join(dir, "answer.json");
    writeFileSync(schemaFile, JSON.stringify(strictSchema(ask.jsonSchema)), "utf8");
    const reply = await runner(codexArgs(ask, schemaFile, answerFile), codexPrompt(ask), dir);
    // The runner keeps only the end of what Codex printed: its last line, the finished turn, is read whole.
    const usage = codexUsage(reply.json?.type === "turn.completed" ? JSON.stringify(reply.json) : reply.output, ask.model);
    let text = "";
    try {
      text = readFileSync(answerFile, "utf8");
    } catch {
      // no answer written
    }
    if (!text.trim()) {
      const failure = failureOf(reply.output, reply.output, reply.code);
      return { answer: undefined, text: "", usage, durationMs: reply.durationMs, failure, ...(LIMIT.test(failure) ? { limited: { until: null } } : {}) };
    }
    return { answer: readJson(text), text, usage, durationMs: reply.durationMs, failure: null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
