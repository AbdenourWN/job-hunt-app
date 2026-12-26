/**
 * Antigravity CLI (Google's `agy`), signed in with a Google account: its headless mode, unmodified, which Google's terms
 * allow another program to start (antigravity.google/docs/faq, read 2026-12-26). The question goes in on stdin as one
 * line of JSON, in an empty folder, and the answer's shape in a file (--json-schema). It is an agent with tools of its
 * own: a deny rule for each kind blocks them (--settings, for this run only). It has no option to replace its own
 * instructions, so ours lead the question. It reports tokens, no price, and answers no web search here.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runnerFor, type ClaudeRunner } from "@/claude/cli";
import type { ModelInfo } from "./models";
import { probe } from "./probe";
import { noUsage, readJson, wholePrompt, type AdapterAsk, type AdapterReply, type Usage } from "./types";

/** The program: where its installer puts it, else on the PATH. A program just installed isn't on a running app's PATH yet. */
export function agyBin(platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string {
  if (process.env.AGY_BIN) return process.env.AGY_BIN;
  const installed =
    platform === "win32"
      ? path.win32.join(process.env.LOCALAPPDATA ?? path.win32.join(os.homedir(), "AppData", "Local"), "agy", "bin", "agy.exe")
      : path.posix.join(os.homedir(), ".local", "bin", "agy");
  return exists(installed) ? installed : platform === "win32" ? "agy.exe" : "agy";
}

export const runAntigravity: ClaudeRunner = (args, prompt, cwd) => runnerFor(agyBin(), "Antigravity")(args, prompt, cwd);

/**
 * This run's settings. Every kind of action its documentation lists is denied, and a deny rule wins over anything you
 * allow in your own settings. "strict" asks before any other tool, and with nobody there to say yes that is a no.
 */
export const AGY_SETTINGS = {
  agentMode: "",
  toolPermission: "strict",
  permissions: { deny: ["read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "command(*)", "unsandboxed(*)", "mcp(*)"] },
};

export function agyArgs(ask: Pick<AdapterAsk, "model">, schemaFile: string, settingsFile: string): string[] {
  return [
    ...["--input-format", "stream-json"],
    ...["--output-format", "stream-json"],
    ...["--json-schema", schemaFile],
    ...["--settings", settingsFile],
    "--disable-slash-commands",
    ...(ask.model ? ["--model", ask.model] : []),
  ];
}

/** The one line that goes in on stdin. */
export const agyInput = (ask: AdapterAsk) => `${JSON.stringify({ event: "user", message: { content: wholePrompt(ask) } })}\n`;

interface AgyResult {
  status?: unknown;
  response?: unknown;
  error?: unknown;
  structured_output?: unknown;
  usage?: Record<string, unknown>;
}

/** The run's last event, which holds the answer, or null when it stopped before one. */
function resultOf(json: Record<string, unknown> | null): AgyResult | null {
  return json?.event === "result" && typeof json.result === "object" && json.result !== null ? (json.result as AgyResult) : null;
}

/** Its input tokens include the cached ones, and its output tokens the thinking. */
export function agyUsage(usage: Record<string, unknown> | undefined, asked: string): Usage {
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  const cached = n(usage?.cache_read_tokens);
  return { ...noUsage(asked || "antigravity"), inputTokens: Math.max(0, n(usage?.input_tokens) - cached), cacheReadTokens: cached, outputTokens: n(usage?.output_tokens) };
}

// What a plan's limit looks like. The docs don't give the words: RESOURCE_EXHAUSTED is what Google's servers answer.
const LIMIT = /RESOURCE_EXHAUSTED|usage limit|rate.?limit|quota|too many requests|\b429\b/i;

/** Why there is no answer, with what to do about the two you can fix. */
function failureOf(result: AgyResult | null, output: string, code: number | null): string {
  // Its events are for programs: only what it says beside them is for you.
  const beside = output.split(/\r?\n/).filter((line) => line.trim() && !line.includes('"event":')).join("\n");
  const said = (typeof result?.error === "string" && result.error.trim()) || beside.trim() || `agy stopped with code ${code} and gave no answer`;
  if (/authentication required|not signed in/i.test(said)) return "you aren't signed in: run agy login in a terminal";
  if (/did not answer within/.test(said)) return "it did not answer within 5 minutes. Versions before 1.6.2 can hang: run agy update in a terminal";
  if (/\bENOENT\b/.test(said)) return "its program, agy, isn't on this computer";
  return said;
}

/** Asks one question. Never throws: a failure comes back in the reply. */
export async function askAntigravity(ask: AdapterAsk, runner: ClaudeRunner = runAntigravity): Promise<AdapterReply> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-agy-"));
  // The agent's own folder, empty: the two files beside it aren't part of what it is shown.
  const work = path.join(dir, "empty");
  try {
    const schemaFile = path.join(dir, "schema.json");
    const settingsFile = path.join(dir, "settings.json");
    writeFileSync(schemaFile, JSON.stringify(ask.jsonSchema), "utf8");
    writeFileSync(settingsFile, JSON.stringify(AGY_SETTINGS), "utf8");
    const reply = await runner(agyArgs(ask, schemaFile, settingsFile), agyInput(ask), work);
    const result = resultOf(reply.json);
    const usage = agyUsage(result?.usage, ask.model);
    const text = typeof result?.response === "string" ? result.response : "";
    const answer = result?.structured_output ?? readJson(text);
    if (result?.status !== "SUCCESS" || (answer === undefined && !text.trim())) {
      const failure = failureOf(result, reply.output, reply.code);
      return { answer: undefined, text: "", usage, durationMs: reply.durationMs, failure, ...(LIMIT.test(failure) ? { limited: { until: null } } : {}) };
    }
    return { answer, text: text || JSON.stringify(answer), usage, durationMs: reply.durationMs, failure: null };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** The models your account gets, from `agy models`: a name to ask for and a label on each line. The effort is part of the name. */
export function modelsIn(out: string): ModelInfo[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const [, id, name] = /^([a-z0-9][\w.-]*)\s{2,}(\S.*?)\s*$/.exec(line) ?? [];
    return id ? [{ id, name, free: false, inPerM: null, outPerM: null, context: null, efforts: [], defaultEffort: null }] : [];
  });
}

/** Asks for them at most every 5 minutes: each kind of request in Settings has its own list. */
let listed: { at: number; models: Promise<ModelInfo[]> } | null = null;
export function antigravityModels(run: typeof probe = probe, now = Date.now()): Promise<ModelInfo[]> {
  if (listed && now - listed.at < 5 * 60_000) return listed.models;
  const mine = { at: now, models: listAntigravityModels(run) };
  listed = mine;
  // A list that failed is asked for again next time.
  mine.models.catch(() => {
    if (listed === mine) listed = null;
  });
  return mine.models;
}

export async function listAntigravityModels(run: typeof probe = probe): Promise<ModelInfo[]> {
  const { code, out } = await run(agyBin(), ["models"], { ms: 20_000 });
  const models = modelsIn(out);
  if (code !== 0 || !models.length) throw new Error(failureOf(null, code === null ? "agy did not list its models" : out, code).slice(0, 300));
  return models;
}
