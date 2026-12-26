/**
 * Where your setup stands: the AI that answered, what you confirmed, and whether you finished. The app's
 * pages stay closed until you finish (src/proxy.ts); after that, what isn't set up only closes the features that
 * need it (src/setup/checks.ts). Small on purpose: the proxy reads it on every page.
 */
import type { AppDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";

/** What setup checks. The first four must work before the app opens; the five pages that ask for them are in wizard.ts. */
export const SETUP_STEPS = ["ai", "profile", "places", "search", "browser", "email", "pdf", "auto"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** What must work before you can finish: an AI, your profile and CV, what to search for and where. */
export const REQUIRED_STEPS: readonly SetupStep[] = ["ai", "profile", "places", "search"];

export interface SetupState {
  /** When you saved your AI, what to search, where, and the automatic tasks: the defaults don't count until you do. */
  confirmed: Partial<Record<"ai" | "search" | "places" | "auto", string>>;
  /** When an AI last answered the wizard's test. */
  aiTestedAt: string | null;
  /** Which one, so setup never saves an AI that hasn't answered. */
  aiTestedFor?: { provider: string; model: string } | null;
  finishedAt: string | null;
}

export const EMPTY_SETUP: SetupState = { confirmed: {}, aiTestedAt: null, finishedAt: null };

/** Your setup, or nothing done yet. */
export const setupState = (db: AppDb): SetupState => getSetting(db, "setup") ?? EMPTY_SETUP;

export function saveSetup(db: AppDb, change: (s: SetupState) => SetupState): SetupState {
  const next = change(setupState(db));
  setSetting(db, "setup", next);
  return next;
}

// Once finished, setup stays finished: the proxy stops asking the database.
let finished = false;

/** Whether the app's pages are open. */
export function setupFinished(db: AppDb): boolean {
  if (finished) return true;
  finished = !!setupState(db).finishedAt;
  return finished;
}
