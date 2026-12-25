/**
 * What works on this computer, step by step, checked for real each time (not from boxes ticked): an AI answers,
 * your profile and CV pass their checks, what to search and where are confirmed, a browser can fill forms, email is
 * connected, and the PDF tools are there. From that, which features are open and what each still needs.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { currentBrowser } from "@/apply/browser";
import type { AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { activePlaces, getSetting } from "@/db/settings";
import { loadCv, loadProfile, ProfileError } from "@/profile/load";
import { REQUIRED_STEPS, SETUP_STEPS, setupState, type SetupStep } from "./state";

export interface StepCheck {
  ok: boolean;
  /** What the check found, in a sentence: shown on the step and wherever a feature is closed. */
  detail: string;
}
export type SetupChecks = Record<SetupStep, StepCheck>;

const win = process.platform === "win32";
let toolsCache: { at: number; missing: string[] } | null = null;

/** Whether a program is on the PATH: `where` on Windows, `which` elsewhere. */
function onPath(bin: string): Promise<boolean> {
  return new Promise((resolve) => execFile(win ? "where.exe" : "which", [bin], { timeout: 5000, windowsHide: true }, (err) => resolve(!err)));
}

/** The PDF tools drafts need that aren't on the PATH: pdflatex (MiKTeX or TeX Live), pdftotext and pdftoppm. Looked at once a minute. */
export async function missingPdfTools(look?: (bin: string) => Promise<boolean>): Promise<string[]> {
  if (!look && toolsCache && Date.now() - toolsCache.at < 60_000) return toolsCache.missing;
  const tools = ["pdflatex", "pdftotext", "pdftoppm"];
  const found = await Promise.all(tools.map((t) => (look ?? onPath)(t)));
  const missing = tools.filter((_, i) => !found[i]);
  if (!look) toolsCache = { at: Date.now(), missing };
  return missing;
}

function aiCheck(db: AppDb): StepCheck {
  const state = setupState(db);
  if (state.aiTestedAt) return { ok: true, detail: "Your AI answered the test." };
  // An install in use before the wizard never pressed Test: a request that worked says as much, however long ago.
  const worked = db.select({ id: claudeCalls.id }).from(claudeCalls).where(eq(claudeCalls.ok, true)).limit(1).get();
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
  const missing = await missingPdfTools();
  return {
    welcome: { ok: state.seen.includes("welcome"), detail: "How the app works." },
    ai: aiCheck(db),
    profile: profileCheck(),
    search: searchCheck(db),
    places: placesCheck(db),
    browser: browserCheck(),
    email: emailCheck(db),
    pdf: missing.length ? { ok: false, detail: `Missing: ${missing.join(", ")}. Drafts need them to make the CV and letter PDFs.` } : { ok: true, detail: "pdflatex, pdftotext and pdftoppm are installed." },
    auto: { ok: !!state.confirmed.auto, detail: "Which work the app may start by itself." },
  };
}

/** Whether you can finish: the welcome seen and every required step working. The steps still missing, in order. */
export function canFinish(checks: SetupChecks): SetupStep[] {
  return SETUP_STEPS.filter((s) => (s === "welcome" || REQUIRED_STEPS.includes(s)) && !checks[s].ok);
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
