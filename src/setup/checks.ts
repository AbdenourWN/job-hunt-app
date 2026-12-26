/**
 * What works on this computer, part by part, checked for real each time (not from boxes ticked): an AI answers,
 * your profile and CV pass their checks, what to search and where are confirmed, a browser can fill forms, email is
 * connected, and PDFs can be made. From that, which features are open and what each still needs.
 */
import { existsSync } from "node:fs";
import { and, eq, ne } from "drizzle-orm";
import { currentBrowser } from "@/apply/browser";
import type { AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { activePlaces, getSetting } from "@/db/settings";
import { canMakePdfs } from "@/draft/tectonic";
import { loadCv, loadProfile, ProfileError } from "@/profile/load";
import { REQUIRED_STEPS, setupState, type SetupStep } from "./state";

export interface StepCheck {
  ok: boolean;
  /** What the check found, in a sentence: shown on the step and wherever a feature is closed. */
  detail: string;
}
export type SetupChecks = Record<SetupStep, StepCheck>;

function aiCheck(db: AppDb): StepCheck {
  const state = setupState(db);
  // Testing an AI isn't choosing it: the first time, it counts once the step is saved. Setups from before that was written down count too.
  if (state.confirmed.ai || (state.aiTestedAt && (state.finishedAt || !state.aiTestedFor))) return { ok: true, detail: "Your AI answered the test." };
  // An install in use before the wizard never pressed Test: a request that worked says as much, however long ago.
  const worked = db.select({ id: claudeCalls.id }).from(claudeCalls).where(and(eq(claudeCalls.ok, true), ne(claudeCalls.purpose, "ai-test"))).limit(1).get();
  return worked ? { ok: true, detail: "Your AI has answered before." } : { ok: false, detail: "No AI has answered yet: pick one and press Test." };
}

function profileCheck(): StepCheck {
  try {
    loadProfile();
    loadCv();
    return { ok: true, detail: "Your profile and CV pass their checks." };
  } catch (err) {
    if (err instanceof ProfileError) return { ok: false, detail: "Your profile and CV aren't complete yet: import your resume or fill them in." };
    throw err;
  }
}

function searchCheck(db: AppDb): StepCheck {
  const s = getSetting(db, "searches");
  const any = s.freehire.length > 0 || s.linkedin.keywords.trim().length > 0;
  if (!any) return { ok: false, detail: "There's nothing to search for yet." };
  const state = setupState(db);
  if (!getSetting(db, "jobPrefs")) return { ok: false, detail: "Write the job titles you want, or ask the AI, then save." };
  return state.confirmed.search ? { ok: true, detail: "Your searches are set." } : { ok: false, detail: "Confirm what to search for." };
}

function placesCheck(db: AppDb): StepCheck {
  const p = activePlaces(db);
  if (!p.countries.size && !p.cities.size && !p.remote) return { ok: false, detail: "Add at least one place, or remote." };
  return setupState(db).confirmed.places ? { ok: true, detail: "Your places are set." } : { ok: false, detail: "Confirm where to look." };
}

function browserCheck(): StepCheck {
  try {
    const b = currentBrowser();
    if (!existsSync(b.exe)) return { ok: false, detail: `${b.name} isn't at ${b.exe} anymore: pick another browser.` };
    return { ok: true, detail: `Forms are filled in ${b.name}.` };
  } catch {
    return { ok: false, detail: "No browser that can fill forms (Brave, Chrome, Edge, Vivaldi, Opera or Chromium)." };
  }
}

function emailCheck(db: AppDb): StepCheck {
  const gmail = getSetting(db, "gmail");
  const reading = !!gmail && !gmail.expired;
  const sending = !!getSetting(db, "mailSender");
  const parts = [reading ? "Gmail is read for replies" : "Gmail isn't read", sending ? "emails can be sent" : "sending isn't set up"];
  return { ok: reading || sending, detail: `${parts.join("; ")}.` };
}

export async function checkSetup(db: AppDb): Promise<SetupChecks> {
  const state = setupState(db);
  return {
    ai: aiCheck(db),
    profile: profileCheck(),
    search: searchCheck(db),
    places: placesCheck(db),
    browser: browserCheck(),
    email: emailCheck(db),
    pdf: canMakePdfs() ? { ok: true, detail: "Tectonic is here: the CV and letter PDFs can be made." } : { ok: false, detail: "Tectonic isn't here. Drafts need it to make the CV and letter PDFs." },
    auto: { ok: !!state.confirmed.auto, detail: "Which work the app may start by itself." },
  };
}

/** What still keeps the app closed, in order. Empty when you can finish. */
export function canFinish(checks: SetupChecks): SetupStep[] {
  return REQUIRED_STEPS.filter((s) => !checks[s].ok);
}

/** The app's features and the steps each needs. A feature whose steps don't all work is closed, with why. */
export const FEATURE_NEEDS = {
  collect: ["search", "places"],
  fit: ["ai", "profile"],
  draft: ["ai", "profile", "pdf"],
  fill: ["ai", "profile", "browser"],
  contacts: ["ai"],
  findEmail: ["browser"],
  messages: ["ai", "profile"],
  companies: ["ai", "profile"],
  resume: ["ai"],
  mailCheck: ["email"],
  send: ["email"],
} as const satisfies Record<string, readonly SetupStep[]>;
export type Feature = keyof typeof FEATURE_NEEDS;

export interface Gate {
  open: boolean;
  /** The steps it still needs, with what their checks found. */
  needs: { step: SetupStep; detail: string }[];
}

/** Whether a feature is open. Email features look at their own half: reading Gmail, or sending. */
export function gateFor(feature: Feature, checks: SetupChecks, db?: AppDb): Gate {
  const needs: { step: SetupStep; detail: string }[] = FEATURE_NEEDS[feature].filter((s) => !checks[s].ok).map((s) => ({ step: s, detail: checks[s].detail }));
  if (db && feature === "mailCheck") {
    const g = getSetting(db, "gmail");
    if (!g || g.expired) return { open: false, needs: [{ step: "email", detail: g ? "Gmail needs reconnecting." : "Gmail isn't connected." }] };
    return { open: true, needs: [] };
  }
  if (db && feature === "send") return getSetting(db, "mailSender") ? { open: true, needs: [] } : { open: false, needs: [{ step: "email", detail: "Sending isn't set up." }] };
  return { open: needs.length === 0, needs };
}
