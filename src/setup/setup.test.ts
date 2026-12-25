import { testCandidate } from "@/candidate/fakes";
import { europeLists } from "@/sources/fakes";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { getSetting, setSetting } from "@/db/settings";
import { testCv } from "@/draft/fakes";
import { canFinish, checkSetup, gateFor, missingPdfTools } from "./checks";
import { closedFeatures, closedNow, RUN_FEATURE, withGates } from "./gates";
import { saveSetup, setupState } from "./state";
import { notifications, runs } from "@/db/schema";
import { queueRun } from "@/db/runs";
import { tick } from "@/worker/loop";

let db: AppDb;
let dir: string;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-setup-"));
  process.env.JOB_HUNT_PRIVATE = dir;
  process.env.JOB_HUNT_BROWSER = path.join(dir, "no-browser.exe");
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  delete process.env.JOB_HUNT_BROWSER;
});

const files = () => {
  writeFileSync(path.join(dir, "profile.md"), "Test Person, looking for a first role.", "utf8");
  writeFileSync(path.join(dir, "cv.json"), JSON.stringify(testCv()), "utf8");
};

describe("setup", () => {
  it("starts empty on a new install, and the required steps are all missing", async () => {
    expect(setupState(db)).toEqual({ seen: [], confirmed: {}, aiTestedAt: null, finishedAt: null });
    const checks = await checkSetup(db);
    expect(canFinish(checks)).toEqual(["welcome", "ai", "profile", "places", "search"]);
    expect(checks.search.detail).toBe("There's nothing to search for yet.");
    expect(checks.browser.ok).toBe(false);
  });

  it("can finish once the welcome is seen, an AI answered, the files pass and searches and places are confirmed", async () => {
    files();
    saveSetup(db, (s) => ({ ...s, seen: ["welcome"], aiTestedAt: "2026-12-24T10:00:00Z", confirmed: { search: "x", places: "x" } }));
    expect((await checkSetup(db)).search.ok).toBe(false);
    setSetting(db, "jobPrefs", { ...testCandidate, field: "nursing", titles: ["Nurse"] });
    setSetting(db, "searches", { ...getSetting(db, "searches"), freehire: [{ name: "nurse", params: { q: "title:nurse" } }] });
    setSetting(db, "locationLists", europeLists);
    const checks = await checkSetup(db);
    expect(canFinish(checks)).toEqual([]);
    // Optional steps don't hold it back: no browser and no email here.
    expect(checks.email).toEqual({ ok: false, detail: "Gmail isn't read; sending isn't set up." });
  });

  it("takes a working AI request, however old, as a working AI", async () => {
    db.insert(claudeCalls).values({ purpose: "fit", model: "m", startedAt: "2026-06-01T10:00:00Z", durationMs: 1, ok: true }).run();
    expect((await checkSetup(db)).ai.ok).toBe(true);
  });

  it("closes the features whose steps don't work, and says why", async () => {
    files();
    saveSetup(db, (s) => ({ ...s, aiTestedAt: "2026-12-24T10:00:00Z" }));
    const checks = await checkSetup(db);
    expect(gateFor("fit", checks)).toEqual({ open: true, needs: [] });
    expect(gateFor("fill", checks)).toEqual({ open: false, needs: [{ step: "browser", detail: checks.browser.detail }] });
    expect(checks.browser.detail).toMatch(/isn't at .*no-browser\.exe anymore/);
    expect(gateFor("send", checks, db)).toEqual({ open: false, needs: [{ step: "email", detail: "Sending isn't set up." }] });
    setSetting(db, "mailSender", { provider: "gmail", host: "smtp.gmail.com", port: 465, address: "test.person@example.com", name: "Test Person", password: "x", savedAt: "2026-12-24T10:00:00Z" });
    expect(gateFor("send", checks, db).open).toBe(true);
    expect(gateFor("mailCheck", checks, db)).toEqual({ open: false, needs: [{ step: "email", detail: "Gmail isn't connected." }] });
  });

  it("tells the buttons what is closed, by the step that opens it", async () => {
    files();
    saveSetup(db, (s) => ({ ...s, aiTestedAt: "2026-12-24T10:00:00Z" }));
    const closed = await closedFeatures(db);
    expect(closed.fill).toMatchObject({ step: "browser" });
    expect(closed.mailCheck).toMatchObject({ step: "email", why: "Gmail isn't connected." });
    expect(closed).not.toHaveProperty("fit");
    expect(await closedNow(db, "fit")).toBeNull();
  });

  it("keeps the worker from starting a closed feature, says so once a day, and lets the rest run", async () => {
    let started = 0;
    const handler = async () => `Ran ${++started}`;
    const handlers = withGates({ mail: handler, check: handler });
    queueRun(db, "mail");
    await tick(db, handlers);
    queueRun(db, "mail");
    await tick(db, handlers);
    queueRun(db, "check");
    await tick(db, handlers);
    expect(started).toBe(1);
    expect(db.select().from(runs).all().map((r) => [r.kind, r.status, r.error])).toEqual([
      ["mail", "failed", "Closed until it's set up. Gmail isn't connected."],
      ["mail", "failed", "Closed until it's set up. Gmail isn't connected."],
      ["check", "done", null],
    ]);
    expect(db.select().from(notifications).all()).toMatchObject([{ body: "Gmail isn't connected.", href: "/setup?step=email" }]);
    expect(RUN_FEATURE).not.toHaveProperty("check");
  });

  it("lists the PDF tools that aren't installed", async () => {
    expect(await missingPdfTools(async (bin) => bin === "pdflatex")).toEqual(["pdftotext", "pdftoppm"]);
  });
});
