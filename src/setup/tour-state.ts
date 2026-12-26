/**
 * The tour's place, kept in the database so it goes on where it stopped; starting and ending it; and what it's told
 * about your setup (src/setup/tour.ts says what that is). The first tour starts when you finish setup: setups
 * finished before the tour existed never get it unasked, and anyone can start it again from Settings.
 */
import { defaultBrowser, findBrowsers, resolveBrowser } from "@/apply/browsers";
import { draftCostLabel } from "@/db/activity";
import type { AppDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { oauthFile, readClient } from "@/mail/google";
import { loadCv } from "@/profile/load";
import { checkSetup } from "./checks";
import { closedFeatures } from "./gates";
import { saveSetup, setupState } from "./state";
import { TOUR_END, type TourFacts, type TourState } from "./tour";

/** The tour while it runs, or null: never started, or finished. */
export function activeTour(db: AppDb): TourState | null {
  const tour = getSetting(db, "tour");
  return tour && !tour.finishedAt ? tour : null;
}

/** Starts the tour from its first stop: right after setup, or again from Settings (a replay, which can be closed). */
export function startTour(db: AppDb, replay: boolean): void {
  setSetting(db, "tour", { stop: 0, startedAt: new Date().toISOString(), replay, finishedAt: null });
}

/** Setup is finished: notes when, the first time, and starts the tour then. */
export function finishSetupAndStartTour(db: AppDb): void {
  if (setupState(db).finishedAt) return;
  saveSetup(db, (state) => ({ ...state, finishedAt: new Date().toISOString() }));
  startTour(db, false);
}

/** Keeps the stop you're on, so the tour goes on from there. */
export function moveTour(db: AppDb, stop: number): void {
  const tour = activeTour(db);
  if (tour) setSetting(db, "tour", { ...tour, stop: Math.min(Math.max(0, Math.trunc(stop)), TOUR_END) });
}

export function finishTour(db: AppDb): void {
  const tour = activeTour(db);
  if (tour) setSetting(db, "tour", { ...tour, finishedAt: new Date().toISOString() });
}

/** Where the browser, email, automatic work and the PDF maker stand, for the tour's stops and its end. */
export async function tourFacts(db: AppDb): Promise<TourFacts> {
  const checks = await checkSetup(db);
  const closed = await closedFeatures(db);
  const found = findBrowsers();
  const byDefault = defaultBrowser();
  const defaultId = byDefault.kind === "chromium" ? byDefault.id : null;
  const choice = getSetting(db, "applyBrowser");
  const there = (id: string | null) => found.find((b) => b.id === id)?.id ?? null;
  let browserName: string | null = null;
  try {
    browserName = resolveBrowser(choice, found, byDefault).name;
  } catch {
    // None to use: the check says so too.
  }
  const sender = getSetting(db, "mailSender");
  const gmail = getSetting(db, "gmail");
  let name = sender?.name ?? "";
  try {
    name ||= loadCv().name;
  } catch {
    // No CV yet: the address stands in for the name.
  }
  const on = getSetting(db, "autoTasks");
  const chosen = !!setupState(db).confirmed.auto || Object.values(on).some(Boolean);
  const { collect, freshness, fit, draft, ...others } = on;
  return {
    browser: {
      ok: checks.browser.ok,
      name: checks.browser.ok ? browserName : null,
      found: found.map((b) => ({ id: b.id, name: b.name, byDefault: b.id === defaultId })),
      pick: there(choice.choice) ?? there(defaultId) ?? found[0]?.id ?? null,
    },
    email: { sending: sender?.address ?? null, reading: gmail && !gmail.expired ? gmail.email : null, client: !!readClient(), clientFile: oauthFile(), name },
    auto: {
      chosen,
      // Before you choose, the two free kinds of work are shown switched on: nothing changes until you save.
      choice: { collect: !chosen || !!collect, freshness: !chosen || !!freshness, fit: !!fit, draft: !!draft, collectEveryHours: getSetting(db, "collectEveryHours") },
      others: Object.values(others).some(Boolean),
      draftsPerDay: getSetting(db, "draftsPerDay"),
      draftCost: draftCostLabel(db),
      closed: { fit: closed.fit?.needs, draft: closed.draft?.needs },
    },
    pdf: checks.pdf.ok,
  };
}
