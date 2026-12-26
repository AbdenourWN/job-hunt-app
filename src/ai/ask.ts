/**
 * askAI: the only way the app asks an AI anything. One question, an answer in an exact shape, checked against it.
 * Which AI answers depends on the task (Settings, AI): Claude Code, Codex, Antigravity, or an AI you added: Claude by API key, or
 * one that speaks the OpenAI chat format (OpenAI, OpenRouter, Ollama, LM Studio…). Every request is recorded in
 * claude_calls with the AI that answered, and none is sent once today's cap is reached. Claude Code is never asked
 * twice (it already retries by itself), nor is a web search (it costs the most). Another AI whose answer has the wrong
 * shape is asked once more, told what was wrong: smaller models need it.
 */
import { z } from "zod";
import { askClaudeCli, jsonSchemaOf } from "@/claude/ask";
import { runClaude, type ClaudeRunner } from "@/claude/cli";
import { nextMidnight, usedTodayUsd } from "@/claude/limits";
import type { AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { getSetting, type AiTask, type ApiProvider } from "@/db/settings";
import { MustWait } from "@/lib/must-wait";
import { askClaudeApi } from "./anthropic";
import { askAntigravity } from "./antigravity";
import { askCodex } from "./codex";
import { askOpenAi, type Fetcher } from "./openai";
import type { Effort } from "./models";
import { isClaudeApi } from "./prices";
import { dropAddedNulls } from "./strict";
import type { AdapterAsk, AdapterReply } from "./types";

/** A model name the AI accepts: "sonnet" or "claude-sonnet-4-6" for Claude, "openai/gpt-5-mini" on OpenRouter, "qwen3:8b" on Ollama… */
export type Model = string;

export interface Ask<S extends z.ZodType> {
  /** Which kind of request: it picks the AI (Settings, AI). */
  task: AiTask;
  /** What it is for ("fit", "draft"), kept in the usage record. */
  purpose: string;
  /** Our fixed instructions. They replace the AI's own where it allows. */
  system: string;
  /** The question itself: the profile, the jobs… */
  prompt: string;
  /** The answer's exact shape: the AI must follow it, and the answer is checked against it. */
  schema: S;
  model: Model;
  effort?: Effort;
  runId?: number | null;
  /** Lets the AI search the web, and nothing else. Only Claude can: Claude Code, or Claude by API key. */
  webSearch?: boolean;
  /** Asks this AI instead of the task's: the Test button. */
  provider?: string;
}

/** The AI that answers a task. */
export type ChosenAi =
  | { kind: "claude"; id: "claude"; name: "Claude" }
  | { kind: "codex"; id: "codex"; name: "Codex" }
  | { kind: "antigravity"; id: "antigravity"; name: "Antigravity" }
  | { kind: "api"; id: string; name: string; provider: ApiProvider };

export const CLAUDE: ChosenAi = { kind: "claude", id: "claude", name: "Claude" };
export const CODEX: ChosenAi = { kind: "codex", id: "codex", name: "Codex" };
export const ANTIGRAVITY: ChosenAi = { kind: "antigravity", id: "antigravity", name: "Antigravity" };

/** Whether this AI can search the web here: Claude Code, or Claude by API key. */
export const searchesWeb = (ai: ChosenAi) => ai.kind === "claude" || (ai.kind === "api" && isClaudeApi(ai.provider));

/** The AI with this id, or null when there is none (an added AI you removed). */
export function aiById(db: AppDb, id: string): ChosenAi | null {
  if (id === "claude") return CLAUDE;
  if (id === "codex") return CODEX;
  if (id === "antigravity") return ANTIGRAVITY;
  const provider = getSetting(db, "aiProviders").find((p) => p.id === id);
  return provider ? { kind: "api", id, name: provider.name, provider } : null;
}

/** The AI picked for a task: Claude unless you picked another. */
export function aiFor(db: AppDb, task: AiTask): ChosenAi {
  const id = getSetting(db, "taskProviders")[task] ?? "claude";
  const ai = aiById(db, id);
  if (!ai) throw new Error(`The AI picked for this (${task}) was removed: pick another in Settings, AI`);
  return ai;
}

/** The programs and requests that reach each AI. Tests swap in fakes. */
export interface AiRunners {
  claude?: ClaudeRunner;
  codex?: ClaudeRunner;
  antigravity?: ClaudeRunner;
  fetcher?: Fetcher;
}

// When an AI says a limit is hit but not when it resets: try again after this.
const LIMIT_RETRY_MS = 15 * 60_000;

/**
 * Asks one question and returns its checked answer. Throws MustWait when the daily cap or a usage limit is reached
 * (the run waits, it doesn't fail), and an Error when the AI can't answer or the answer has the wrong shape.
 * `runner` is Claude Code's, kept apart because every worker test passes one.
 */
export async function askAI<S extends z.ZodType>(db: AppDb, ask: Ask<S>, runner: ClaudeRunner = runClaude, others: AiRunners = {}): Promise<z.output<S>> {
  const ai = ask.provider ? aiById(db, ask.provider) : aiFor(db, ask.task);
  if (!ai) throw new Error("That AI was removed: pick another in Settings, AI");
  const cap = getSetting(db, "dailyCapUsd");
  const used = usedTodayUsd(db);
  if (cap > 0 && used >= cap) {
    throw new MustWait(`Today's AI cap is reached ($${used.toFixed(2)} of $${cap.toFixed(2)})`, nextMidnight());
  }
  if (ask.webSearch && !searchesWeb(ai)) throw new Error(`${ai.name} can't search the web here: pick Claude for this in Settings, AI`);

  const jsonSchema = jsonSchemaOf(ask.schema);
  const send = (fix?: AdapterAsk["fix"]): Promise<AdapterReply> => {
    const request: AdapterAsk = { system: ask.system, prompt: ask.prompt, jsonSchema, model: ask.model, effort: ask.effort, webSearch: ask.webSearch, fix };
    if (ai.kind === "claude") return askClaudeCli(request, others.claude ?? runner);
    if (ai.kind === "codex") return askCodex(request, others.codex);
    if (ai.kind === "antigravity") return askAntigravity(request, others.antigravity);
    return (isClaudeApi(ai.provider) ? askClaudeApi : askOpenAi)(ai.provider, request, others.fetcher);
  };

  let fix: AdapterAsk["fix"];
  for (;;) {
    const startedAt = new Date().toISOString();
    const reply = await send(fix);
    const record = (error: string | null) =>
      db
        .insert(claudeCalls)
        .values({ runId: ask.runId ?? null, purpose: ask.purpose, provider: ai.id, startedAt, durationMs: reply.durationMs, ...reply.usage, ok: error === null, error })
        .run();

    if (reply.failure) {
      record(reply.failure.slice(0, 1000));
      if (reply.limited) throw new MustWait(`Your ${ai.name} usage limit is reached`, reply.limited.until ?? new Date(Date.now() + LIMIT_RETRY_MS));
      throw new Error(`${ai.name} could not answer: ${reply.failure.slice(0, 300)}`);
    }
    const answer = ai.kind === "codex" ? dropAddedNulls(reply.answer, jsonSchema) : reply.answer;
    const parsed = ask.schema.safeParse(answer);
    if (parsed.success) {
      record(null);
      return parsed.data;
    }
    const why = `${ai.name}'s answer did not have the expected shape: ${z.prettifyError(parsed.error).slice(0, 500)}`;
    record(why);
    if (ai.kind === "claude" || ask.webSearch || fix) throw new Error(why);
    fix = { said: reply.text.slice(0, 20_000), why: z.prettifyError(parsed.error).slice(0, 1000) };
  }
}
