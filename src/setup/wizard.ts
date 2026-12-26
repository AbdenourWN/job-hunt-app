/**
 * The first run's five steps: your AI, your resume, about you, the jobs you want, ready. What each one saved is read
 * back here, so the page knows where you are; what must work before the app opens is checked in checks.ts.
 */
import type { AppDb } from "@/db/client";
import { aboutOf } from "@/search/about";
import type { SetupChecks } from "./checks";
import type { SetupStep } from "./state";

export const WIZARD = ["ai", "resume", "about", "jobs", "ready"] as const;
export type WizardStep = (typeof WIZARD)[number];

export const WIZARD_LABELS: Record<WizardStep, string> = { ai: "Your AI", resume: "Your resume", about: "About you", jobs: "Jobs you want", ready: "Ready" };

/** Setup you can leave for later. Each has a page of its own once the app is open. */
export const OPTIONAL_STEPS = ["browser", "email", "auto", "pdf"] as const;
export type OptionalStep = (typeof OPTIONAL_STEPS)[number];

const FROM_CHECK: Partial<Record<SetupStep, WizardStep>> = { ai: "ai", profile: "resume", places: "jobs", search: "jobs" };

/** Which page a link asks for: a step, an optional part, or one of the checks' own names. Null when it names none. */
export function pageFor(step: string | undefined): WizardStep | OptionalStep | null {
  const known = [...WIZARD, ...OPTIONAL_STEPS].find((s) => s === step);
  return known ?? FROM_CHECK[step as SetupStep] ?? null;
}

/** The steps still to do, in order. Empty when you're ready. */
export function stepsLeft(db: AppDb, checks: SetupChecks): WizardStep[] {
  const about = aboutOf(db);
  const done: Record<Exclude<WizardStep, "ready">, boolean> = {
    ai: checks.ai.ok,
    resume: checks.profile.ok && !!about.background,
    about: !!about.home && !!about.sponsor && !!about.languages?.length,
    jobs: checks.search.ok && checks.places.ok,
  };
  return WIZARD.filter((s) => s !== "ready" && !done[s]);
}
