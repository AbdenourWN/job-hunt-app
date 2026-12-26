"use server";
/** Setup's buttons: testing an AI, saving each step whole, and opening the app. What's missing comes back in words. */
import { refresh } from "next/cache";
import { z } from "zod";
import { listClaudeModels } from "@/ai/anthropic";
import { DEFAULT_CLAUDE_MODEL, type ModelInfo } from "@/ai/models";
import { listModels } from "@/ai/openai";
import { isClaudeApi } from "@/ai/prices";
import { getDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import type { SaveResult } from "@/profile/save";
import { canFinish, checkSetup } from "@/setup/checks";
import type { Problem } from "@/setup/problem";
import { saveSetup } from "@/setup/state";
import { chooseAi, saveAboutYou, saveJobsYouWant, saveResume, type JobsStep, type ResumeStep } from "@/setup/steps";
import { finishSetupAndStartTour } from "@/setup/tour-state";
import { stepsLeft, WIZARD_LABELS } from "@/setup/wizard";
import { saveApiProvider, testAi } from "./ai-actions";

const TryInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("claude") }),
  z.object({ kind: z.literal("codex") }),
  z.object({ kind: z.literal("antigravity") }),
  z.object({ kind: z.literal("api"), name: z.string().trim().max(40), baseUrl: z.string().trim().max(500), key: z.string().trim().max(500), model: z.string().trim().max(200) }),
]);

/** What a test found. An API that works but has no model picked yet comes back with its models to pick from. */
export type Tried = { ok: true; provider: string; model: string; message: string } | { ok: false; message: string; models?: ModelInfo[] };

/** Tests an AI with one short question. For an API: checks the address and key, saves them, and asks the model you picked. */
export async function tryAi(input: z.input<typeof TryInput>): Promise<Tried> {
  const v = TryInput.parse(input);
  const db = getDb();
  if (v.kind !== "api") {
    const inUse = (getSetting(db, "taskProviders").fit ?? "claude") === v.kind;
    const model = inUse ? getSetting(db, "fitModel") : v.kind === "claude" ? DEFAULT_CLAUDE_MODEL : "";
    const r = await testAi({ provider: v.kind, model });
    return r.ok ? { ok: true, provider: v.kind, model, message: r.message } : { ok: false, message: r.message };
  }

  const baseUrl = v.baseUrl.replace(/\/+$/, "");
  const old = getSetting(db, "aiProviders").find((p) => p.baseUrl === baseUrl);
  const apiKey = v.key || old?.apiKey || null;
  let models: ModelInfo[];
  try {
    models = await (isClaudeApi({ baseUrl }) ? listClaudeModels : listModels)({ baseUrl, apiKey });
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  const model = v.model || (isClaudeApi({ baseUrl }) && models.some((m) => m.id === DEFAULT_CLAUDE_MODEL) ? DEFAULT_CLAUDE_MODEL : "");
  if (!model) return { ok: false, message: models.length ? "It works. Pick a model, then test it." : "It works, but it lists no models. Type the model's name, then test it.", models };
  const before = getSetting(db, "aiProviders");
  let provider: string;
  try {
    provider = await saveApiProvider({ id: old?.id, name: old?.name ?? (v.name || new URL(baseUrl).hostname.slice(0, 40)), baseUrl, apiKey: v.key });
  } catch (err) {
    return { ok: false, message: err instanceof z.ZodError ? (err.issues[0]?.message ?? "Check the address.") : err instanceof Error ? err.message : String(err) };
  }
  const r = await testAi({ provider, model });
  if (r.ok) return { ok: true, provider, model, message: r.message };
  // A key that worked before isn't lost to one that doesn't.
  if (old?.apiKey && v.key) setSetting(db, "aiProviders", before);
  return { ok: false, message: r.message, models };
}

/** Step 1: this AI answers from now on. */
export async function saveAiStep(pick: { provider: string; model: string }): Promise<Problem[]> {
  const problems = await chooseAi(getDb(), z.object({ provider: z.string().max(80), model: z.string().max(200) }).parse(pick));
  if (!problems.length) refresh();
  return problems;
}

const S = z.string().max(20_000);
const Links = z.array(z.object({ label: S, url: S })).max(100);
const CvInput = z.object({
  name: S, signAs: S, headline: S,
  contact: z.object({ location: S, phone: S, email: S, links: Links }),
  summaries: z.array(z.object({ id: S, text: S })).max(100),
  skills: z.array(z.object({ label: S, items: z.array(S).max(500) })).max(100),
  experience: z.array(z.object({ id: S, role: S, company: S, place: S, dates: S, show: z.number(), lines: z.array(S).max(200) })).max(100),
  projects: z.array(z.object({ id: S, name: S, links: Links, show: z.number(), lines: z.array(S).max(200) })).max(100),
  education: z.array(z.object({ degree: S, school: S, dates: S })).max(100),
  languages: z.array(S).max(100), softSkills: z.array(S).max(100),
});
const ResumeInput = z.object({
  cv: CvInput,
  profile: z.object({ intro: S, sections: z.array(z.object({ title: S, body: S })).max(60) }),
  background: S,
  target: z.enum(["cv", "detailed"]),
});

/** Step 2, and an import in Settings: your CV, your profile and your one line, saved together or not at all. */
export async function saveResumeStep(input: ResumeStep): Promise<SaveResult> {
  const v = ResumeInput.safeParse(input);
  if (!v.success) return { ok: false, issues: [{ path: "", message: "Some part is too long." }] };
  const result = saveResume(getDb(), v.data);
  if (result.ok) refresh();
  return result;
}

/** Step 3: about you. */
export async function saveAboutStep(input: { home: string | null; sponsor: string | null; languages: { name: string; level: string }[]; no: string[] }): Promise<Problem[]> {
  const no = z.array(z.string().max(500)).max(50).parse(input.no);
  const problems = saveAboutYou(getDb(), input, no);
  if (!problems.length) refresh();
  return problems;
}

/** Step 4: the jobs you want, and where. */
export async function saveJobsStep(input: JobsStep): Promise<Problem[]> {
  const problems = saveJobsYouWant(getDb(), input);
  if (!problems.length) refresh();
  return problems;
}

/** Says you've looked at the automatic tasks: they all start off. */
export async function confirmAuto(): Promise<void> {
  saveSetup(getDb(), (state) => ({ ...state, confirmed: { ...state.confirmed, auto: new Date().toISOString() } }));
  refresh();
}

/** Step 5: opens the app, when everything it needs works. Otherwise, what's still missing. */
export async function finishSetup(): Promise<Problem[]> {
  const db = getDb();
  const checks = await checkSetup(db);
  const left = stepsLeft(db, checks);
  if (left.length || canFinish(checks).length) {
    refresh();
    return [{ field: "", text: `Still to do: ${left.map((s) => WIZARD_LABELS[s]).join(", ")}.` }];
  }
  // The first time, the guided tour comes next.
  finishSetupAndStartTour(db);
  refresh();
  return [];
}
