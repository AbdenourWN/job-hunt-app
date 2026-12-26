import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { saveSetup, setupState } from "./state";
import { autoSummary, emailSummary, endRows, TOUR_END, type AutoChoice, type TourFacts } from "./tour";
import { activeTour, finishSetupAndStartTour, finishTour, moveTour, startTour, tourFacts } from "./tour-state";

let db: AppDb;
let dir: string;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-tour-"));
  process.env.JOB_HUNT_PRIVATE = dir;
  // The browser check reads this instead of the real database.
  process.env.JOB_HUNT_BROWSER = path.join(dir, "no-browser.exe");
});
afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  delete process.env.JOB_HUNT_BROWSER;
});

const NONE: AutoChoice = { collect: false, freshness: false, fit: false, draft: false, collectEveryHours: 6 };

describe("the tour's place", () => {
  it("never starts by itself for a setup finished before the tour existed", () => {
    saveSetup(db, (state) => ({ ...state, finishedAt: "2026-12-01T10:00:00Z" }));
    finishSetupAndStartTour(db);
    expect(activeTour(db)).toBeNull();
    expect(setupState(db).finishedAt).toBe("2026-12-01T10:00:00Z");
  });

  it("starts at the first stop when setup is finished the first time, and isn't a replay", () => {
    finishSetupAndStartTour(db);
    expect(setupState(db).finishedAt).not.toBeNull();
    expect(activeTour(db)).toMatchObject({ stop: 0, replay: false, finishedAt: null });
  });

  it("keeps the stop you're on, up to the end", () => {
    startTour(db, false);
    moveTour(db, 4);
    expect(activeTour(db)?.stop).toBe(4);
    moveTour(db, 99);
    expect(activeTour(db)?.stop).toBe(TOUR_END);
  });

  it("stays over once finished, until it's started again from Settings, which can be closed", () => {
    startTour(db, false);
    moveTour(db, 6);
    finishTour(db);
    moveTour(db, 3);
    expect(activeTour(db)).toBeNull();
    expect(getSetting(db, "tour")?.stop).toBe(6);
    startTour(db, true);
    expect(activeTour(db)).toMatchObject({ stop: 0, replay: true });
  });
});

describe("what the tour says about the parts you may leave for later", () => {
  it("suggests the two free kinds of work until you choose, then shows your choice", async () => {
    expect((await tourFacts(db)).auto).toMatchObject({ chosen: false, others: false, choice: { collect: true, freshness: true, fit: false, draft: false } });
    saveSetup(db, (state) => ({ ...state, confirmed: { ...state.confirmed, auto: "2026-12-26T10:00:00Z" } }));
    expect((await tourFacts(db)).auto).toMatchObject({ chosen: true, others: false, choice: { collect: false, freshness: false, fit: false, draft: false } });
  });

  it("takes work already switched on in Settings as your choice, the kinds it doesn't list too", async () => {
    setSetting(db, "autoTasks", { fit: true, mail: false });
    expect((await tourFacts(db)).auto).toMatchObject({ chosen: true, others: false, choice: { collect: false, freshness: false, fit: true, draft: false } });
    setSetting(db, "autoTasks", { mail: true });
    const { auto } = await tourFacts(db);
    expect(auto).toMatchObject({ chosen: true, others: true, choice: { collect: false, freshness: false, fit: false, draft: false } });
    expect(autoSummary(auto)).toBe("Only the work you switched on in Settings runs by itself.");
  });

  it("knows what's missing: email, Google's file, and what scoring still needs", async () => {
    const facts = await tourFacts(db);
    expect(facts.email).toEqual({ sending: null, reading: null, client: false, clientFile: path.join(dir, "google-oauth.json"), name: "" });
    expect(facts.auto.closed.fit).toBeTruthy();
    expect(facts.browser.ok).toBe(false);
  });

  it("says the work in one sentence", () => {
    expect(autoSummary({ choice: { ...NONE, collect: true }, others: true })).toBe("Looks for new jobs every 6 hours.");
    expect(autoSummary({ choice: { ...NONE, collect: true, freshness: true, fit: true, collectEveryHours: 24 }, others: false })).toBe("Looks for new jobs once a day, removes jobs that closed and scores new jobs.");
    expect(autoSummary({ choice: NONE, others: false })).toBe("Nothing runs by itself: you start each task.");
  });

  it("says email in one sentence, or nothing while it isn't set up", () => {
    expect(emailSummary({ sending: "dana@example.com", reading: null })).toBe("Emails go out from dana@example.com.");
    expect(emailSummary({ sending: "dana@example.com", reading: "dana@example.com" })).toBe("Emails go out from dana@example.com and replies are spotted in Gmail.");
    expect(emailSummary({ sending: null, reading: null })).toBeNull();
  });

  it("ends with each part, set up or left for later, and the PDF maker only when it's missing", () => {
    const facts: TourFacts = {
      browser: { ok: true, name: "Brave", found: [], pick: null },
      email: { sending: null, reading: null, client: false, clientFile: "", name: "" },
      auto: { chosen: true, choice: { ...NONE, collect: true }, others: false, draftsPerDay: 5, draftCost: "about $0.05", closed: {} },
      pdf: true,
    };
    expect(endRows(facts)).toEqual([
      { step: "browser", title: "Form-filling browser", done: true, detail: "The app fills forms in Brave." },
      { step: "auto", title: "Automatic work", done: true, detail: "Looks for new jobs every 6 hours." },
      { step: "email", title: "Email", done: false, detail: "Left for later. Sending and spotting replies wait until then." },
    ]);
    expect(endRows({ ...facts, pdf: false }).at(-1)).toMatchObject({ step: "pdf", done: false });
  });
});
