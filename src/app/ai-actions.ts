"use server";
/**
 * Settings, AI tab: the AIs you add, which one answers each kind of request, and the checks. The Test button is the
 * one place the web program asks an AI itself: one tiny question, so you see at once whether it works.
 */
import { saveSetup } from "@/setup/state";
import { refresh } from "next/cache";
import { z } from "zod";
import { listClaudeModels } from "@/ai/anthropic";
import { antigravityModels } from "@/ai/antigravity";
import { askAI, aiById, searchesWeb } from "@/ai/ask";
import { detectAis, type Detected } from "@/ai/detect";
import { DEFAULT_CLAUDE_MODEL, EFFORTS, type ModelInfo } from "@/ai/models";
import { listModels } from "@/ai/openai";
import { isClaudeApi } from "@/ai/prices";
import { getDb } from "@/db/client";
import { AI_TASKS, getSetting, setSetting, WEB_SEARCH_TASKS, type AiTask, type ApiProvider } from "@/db/settings";
import { MustWait } from "@/lib/must-wait";

const Effort = z.enum(EFFORTS).nullable();
const Task = z.enum(AI_TASKS);

/** What this computer has: Claude Code, Codex, Antigravity, Ollama, LM Studio. */
export async function lookForAis(): Promise<Detected> {
  return detectAis();
}

/** An address the app may send a key to: https anywhere, plain http only on this computer. */
const Address = z
  .string()
  .trim()
  .url()
  .refine((u) => {
    const url = new URL(u);
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  }, "Use https, or http only for localhost");

const ProviderInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
  name: z.string().trim().min(1).max(40),
  baseUrl: Address,
  /** Empty keeps the key saved before; null removes it. */
  apiKey: z.string().trim().max(500).nullable(),
});

/** Adds an AI, or changes one you added. Returns its id. */
export async function saveApiProvider(input: z.input<typeof ProviderInput>): Promise<string> {
  const v = ProviderInput.parse(input);
  // A plan's login token isn't an API key, and Anthropic allows it only in Claude Code.
  if (isClaudeApi(v) && /^sk-\w+-(oat|ort|admin)/.test(v.apiKey ?? "")) throw new Error("That isn't an API key: make one at platform.claude.com. A Claude plan's login works only in Claude Code");
  const db = getDb();
  const list = getSetting(db, "aiProviders");
  const old = v.id ? list.find((p) => p.id === v.id) : undefined;
  const id = old?.id ?? `${v.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "ai"}-${Date.now().toString(36)}`;
  const apiKey = v.apiKey === null ? null : v.apiKey || old?.apiKey || null;
  const provider: ApiProvider = { id, name: v.name, baseUrl: v.baseUrl.replace(/\/+$/, ""), apiKey };
  setSetting(db, "aiProviders", old ? list.map((p) => (p.id === id ? provider : p)) : [...list, provider]);
  refresh();
  return id;
}

/** Removes an AI you added. The tasks it answered go back to Claude: returns them. */
export async function removeApiProvider(id: string): Promise<AiTask[]> {
  const db = getDb();
  setSetting(db, "aiProviders", getSetting(db, "aiProviders").filter((p) => p.id !== id));
  const tasks = getSetting(db, "taskProviders");
  const moved = AI_TASKS.filter((t) => tasks[t] === id);
  setSetting(db, "taskProviders", Object.fromEntries(Object.entries(tasks).filter(([, p]) => p !== id)));
  for (const t of moved) setSetting(db, `${t}Model`, DEFAULT_CLAUDE_MODEL);
  refresh();
  return moved;
}

/** The models an added AI offers, also the free check that its address and key work; or the ones your Antigravity account gets. */
export async function modelsOf(id: string): Promise<{ models: ModelInfo[] } | { error: string }> {
  const ai = aiById(getDb(), z.string().parse(id));
  if (ai?.kind !== "api" && ai?.kind !== "antigravity") return { error: "No such AI" };
  try {
    if (ai.kind === "antigravity") return { models: await antigravityModels() };
    return { models: await (isClaudeApi(ai.provider) ? listClaudeModels : listModels)(ai.provider) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

const TaskAi = z.object({ task: Task, provider: z.string().min(1).max(80), model: z.string().trim().max(200), effort: Effort });

/** Which AI, model and effort answer one kind of request. */
export async function saveTaskAi(input: z.input<typeof TaskAi>) {
  const v = TaskAi.parse(input);
  const db = getDb();
  const ai = aiById(db, v.provider);
  if (!ai) throw new Error("No such AI");
  if (WEB_SEARCH_TASKS.includes(v.task) && !searchesWeb(ai)) throw new Error("Only Claude can search the web for this, for now");
  if (ai.kind === "api" && !v.model) throw new Error("Pick a model");
  if (ai.kind === "claude" && !/^(claude-[a-z0-9-]+|sonnet|haiku|opus)$/.test(v.model)) throw new Error("Not a Claude model");
  const others = Object.fromEntries(Object.entries(getSetting(db, "taskProviders")).filter(([t]) => t !== v.task));
  setSetting(db, "taskProviders", ai.kind === "claude" ? others : { ...others, [v.task]: ai.id });
  setSetting(db, `${v.task}Model`, v.model);
  // Codex effort isn't set (not in its exec docs, not tested), and Antigravity's is part of the model's name; an API takes
  // it only for models that name effort levels.
  setSetting(db, `${v.task}Effort`, ai.kind === "codex" || ai.kind === "antigravity" ? null : v.effort);
  refresh();
}

const Test = z.object({ provider: z.string().min(1).max(80), model: z.string().trim().max(200) });

/** One tiny question to this AI and model. Recorded like any request (purpose "ai-test"). */
export async function testAi(input: z.input<typeof Test>): Promise<{ ok: boolean; message: string }> {
  const v = Test.parse(input);
  const started = Date.now();
  try {
    const answer = await askAI(getDb(), {
      task: "fit",
      provider: v.provider,
      purpose: "ai-test",
      system: "You check that a connection works. Answer in the JSON shape asked.",
      prompt: 'Reply with ok set to true and said set to "ready".',
      schema: z.object({ ok: z.boolean(), said: z.string() }),
      model: v.model,
    });
    if (answer.ok) saveSetup(getDb(), (s) => ({ ...s, aiTestedAt: new Date().toISOString(), aiTestedFor: v }));
    return { ok: answer.ok, message: `Answered in ${((Date.now() - started) / 1000).toFixed(1)} s` };
  } catch (err) {
    return { ok: false, message: err instanceof MustWait ? `${err.message}: try later` : err instanceof Error ? err.message : String(err) };
  }
}

const Spending = z.object({ dailyCapUsd: z.number().min(0).max(50), draftMinScore: z.number().int().min(0).max(100), draftsPerDay: z.number().int().min(0).max(50) });

/** The daily cap and the automatic drafts' threshold and number. */
export async function saveSpending(input: z.input<typeof Spending>) {
  const v = Spending.parse(input);
  const db = getDb();
  setSetting(db, "dailyCapUsd", v.dailyCapUsd);
  setSetting(db, "draftMinScore", v.draftMinScore);
  setSetting(db, "draftsPerDay", v.draftsPerDay);
  refresh();
}
