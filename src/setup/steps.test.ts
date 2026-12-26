import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testCandidate } from "@/candidate/fakes";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { DEFAULTS, getSetting, setSetting } from "@/db/settings";
import { testCv } from "@/draft/fakes";
import { toForm } from "@/profile/cv-form";
import { loadCv, loadProfile } from "@/profile/load";
import { aboutOf, homeFrom, languagesFrom, saveAbout } from "@/search/about";
import { linkedinKeywordsFor } from "@/search/plan";
import { checkSetup } from "./checks";
import { saveSetup, setupState } from "./state";
import { chooseAi, dealBreakers, saveAboutYou, saveJobsYouWant, saveResume, type JobsStep, type ResumeStep } from "./steps";
import { pageFor, stepsLeft } from "./wizard";

let db: AppDb;
let dir: string;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-steps-"));
  process.env.JOB_HUNT_PRIVATE = dir;
  // The browser check reads this instead of the real database.
  process.env.JOB_HUNT_BROWSER = path.join(dir, "no-browser.exe");
});
afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  delete process.env.JOB_HUNT_BROWSER;
});

const tested = (provider: string, model: string) => saveSetup(db, (s) => ({ ...s, aiTestedAt: "2026-12-26T10:00:00Z", aiTestedFor: { provider, model } }));
const resume = (change: Partial<ResumeStep> = {}): ResumeStep => ({
  cv: toForm(testCv()),
  profile: { intro: "Test Person, a nurse.", sections: [{ title: "Skills", body: "Wound care" }, { title: "Deal-breakers", body: "" }] },
  background: "a nurse with four years on surgical wards",
  target: "cv",
  ...change,
});
const about = { home: "nl", sponsor: "no", languages: [{ name: "English", level: "work" }] };
const jobs: JobsStep = { titles: ["Nurse"], field: "Nursing", levels: ["junior"], categories: [], places: [{ kind: "country", code: "nl" }], remote: false };

describe("the first run", () => {
  it("goes through the steps in order, each saved whole, until nothing is left", async () => {
    const left = async () => stepsLeft(db, await checkSetup(db));
    expect(await left()).toEqual(["ai", "resume", "about", "jobs"]);
    // Answering the test isn't choosing it.
    tested("claude", DEFAULTS.fitModel);
    expect((await left())[0]).toBe("ai");
    expect(await chooseAi(db, { provider: "claude", model: DEFAULTS.fitModel })).toEqual([]);
    // Nor does testing another one afterwards undo it.
    tested("codex", "");
    expect(await left()).toEqual(["resume", "about", "jobs"]);
    expect(saveResume(db, resume())).toEqual({ ok: true, changed: true });
    expect(await left()).toEqual(["about", "jobs"]);
    expect(saveAboutYou(db, about, ["Night shifts"])).toEqual([]);
    expect(await left()).toEqual(["jobs"]);
    expect(saveJobsYouWant(db, jobs)).toEqual([]);
    expect(await left()).toEqual([]);
    expect(getSetting(db, "jobPrefs")).toEqual({ ...about, background: "a nurse with four years on surgical wards", titles: ["Nurse"], field: "Nursing", levels: ["junior"], categories: [] });
    expect(getSetting(db, "aboutDraft")).toBeNull();
    expect(getSetting(db, "searches").linkedin.keywords).toBe(linkedinKeywordsFor({ titles: ["Nurse"], levels: ["junior"] }));
    expect(getSetting(db, "searches").freehire).toHaveLength(1);
  });

  it("leads old links to the page that has their question now", () => {
    expect(["profile", "places", "search", "email", "resume", "welcome", undefined].map(pageFor)).toEqual(["resume", "jobs", "jobs", "email", "resume", null, null]);
  });
});

describe("your AI", () => {
  const provider = (id: string, baseUrl: string) => setSetting(db, "aiProviders", [{ id, name: "Test AI", baseUrl, apiKey: "k" }]);

  it("isn't saved before it has answered", async () => {
    expect(await chooseAi(db, { provider: "codex", model: "" })).toEqual([{ field: "ai-test", text: "Test Codex first, so you know it answers." }]);
    tested("claude", DEFAULTS.fitModel);
    expect(await chooseAi(db, { provider: "codex", model: "" })).toHaveLength(1);
    expect(getSetting(db, "taskProviders")).toEqual({});
  });

  it("answers everything but the web searches, which stay with Claude", async () => {
    provider("other", "https://openrouter.ai/api/v1");
    tested("other", "some/model");
    expect(await chooseAi(db, { provider: "other", model: "some/model" })).toEqual([]);
    const tasks = getSetting(db, "taskProviders");
    expect([tasks.fit, tasks.draft, tasks.contact, tasks.opinions]).toEqual(["other", "other", undefined, undefined]);
    expect([getSetting(db, "draftModel"), getSetting(db, "draftEffort")]).toEqual(["some/model", null]);
    expect(getSetting(db, "contactModel")).toBe(DEFAULTS.contactModel);
  });

  it("answers the web searches too when it is Claude by API key, at the efforts measured for it", async () => {
    provider("key", "https://api.anthropic.com/v1");
    tested("key", "claude-sonnet-4-6");
    await chooseAi(db, { provider: "key", model: "claude-sonnet-4-6" });
    expect(getSetting(db, "taskProviders").contact).toBe("key");
    expect([getSetting(db, "fitEffort"), getSetting(db, "contactEffort")]).toEqual(["low", null]);
  });

  it("changes nothing you tuned when it's the one already in use", async () => {
    tested("claude", DEFAULTS.fitModel);
    setSetting(db, "draftModel", "claude-opus-5-6");
    expect(await chooseAi(db, { provider: "claude", model: DEFAULTS.fitModel })).toEqual([]);
    expect(getSetting(db, "draftModel")).toBe("claude-opus-5-6");
  });
});

describe("your resume", () => {
  it("saves the profile and the CV together, without the empty sections", () => {
    expect(saveResume(db, resume()).ok).toBe(true);
    expect(loadCv().name).toBe(testCv().name);
    expect(loadProfile()).toContain("## Skills");
    expect(loadProfile()).not.toContain("Deal-breakers");
    expect(aboutOf(db).background).toMatch(/^a nurse/);
  });

  it("writes nothing when any of the three has a problem, and says all of them", () => {
    const cv = toForm(testCv());
    const result = saveResume(db, resume({ cv: { ...cv, contact: { ...cv.contact, phone: "" } }, background: "" }));
    expect(result).toEqual({ ok: false, issues: [{ path: "background", message: "Say your experience in one line." }, { path: "contact.phone", message: "must not be empty" }] });
    expect(saveResume(db, resume({ background: "" })).ok).toBe(false);
    expect(saveResume(db, resume({ profile: { intro: "", sections: [] } })).ok).toBe(false);
    expect(existsSync(path.join(dir, "cv.json")) || existsSync(path.join(dir, "profile.md"))).toBe(false);
  });

  it("can go to the detailed resume instead, and leaves the CV as it was", () => {
    saveResume(db, resume());
    const before = readFileSync(path.join(dir, "cv.json"), "utf8");
    const cv = toForm(testCv());
    expect(saveResume(db, resume({ target: "detailed", cv: { ...cv, languages: ["Dutch"] } })).ok).toBe(true);
    expect(readFileSync(path.join(dir, "cv.json"), "utf8")).toBe(before);
    expect(readFileSync(path.join(dir, "cv-detailed.json"), "utf8")).toContain("Dutch");
  });
});

describe("about you", () => {
  it("says which answers are missing and keeps the rest unsaved", () => {
    expect(saveAboutYou(db, { home: null, sponsor: null, languages: [] }, []).map((p) => p.field)).toEqual(["about-home", "about-visa", "about-languages"]);
    expect(saveAboutYou(db, { ...about, sponsor: null }, [])).toEqual([{ field: "about-visa", text: "Say whether you need a work visa." }]);
    expect(aboutOf(db).home).toBeUndefined();
  });

  it("writes your deal-breakers into the profile, and only touches it when they change", () => {
    saveResume(db, resume());
    saveAboutYou(db, about, ["Night shifts", "No car, so nothing far from a station"]);
    expect(dealBreakers()).toEqual(["Night shifts", "No car, so nothing far from a station"]);
    const own = `${loadProfile()}\n\n\nMy own spacing.\n`;
    writeFileSync(path.join(dir, "profile.md"), own, "utf8");
    saveAboutYou(db, about, dealBreakers());
    expect(readFileSync(path.join(dir, "profile.md"), "utf8")).toBe(own);
    saveAboutYou(db, about, []);
    expect(loadProfile()).not.toContain("Deal-breakers");
    expect(loadProfile()).toContain("Wound care");
  });

  it("goes with the job titles once they're saved", () => {
    setSetting(db, "jobPrefs", { ...testCandidate, writeIn: "english" });
    saveAbout(db, { home: "pt" });
    expect(getSetting(db, "jobPrefs")).toEqual({ ...testCandidate, writeIn: "english", home: "pt" });
    expect(getSetting(db, "aboutDraft")).toBeNull();
  });

  it("reads languages and the country from a CV, for you to check", () => {
    expect(languagesFrom(["English (C1)", "Spanish: basic", "Portuguese (native)", "Klingon"])).toEqual([{ name: "English", level: "work" }, { name: "Portuguese", level: "work" }, { name: "Spanish", level: "some" }]);
    expect([homeFrom("Utrecht, Netherlands"), homeFrom("Exampletown"), homeFrom("")]).toEqual(["nl", null, null]);
  });
});

describe("the jobs you want", () => {
  beforeEach(() => {
    saveResume(db, resume());
    saveAboutYou(db, about, []);
  });

  it("says everything that's missing at once, and saves nothing", () => {
    expect(saveJobsYouWant(db, { ...jobs, titles: [], field: "", places: [] }).map((p) => p.field)).toEqual(["jobs-titles", "jobs-field", "jobs-places"]);
    expect(getSetting(db, "jobPrefs")).toBeNull();
    expect(setupState(db).confirmed).toEqual({});
    expect(saveJobsYouWant(db, { ...jobs, places: [], remote: true })).toEqual([]);
  });

  it("keeps the other lists, focus countries and LinkedIn words you wrote yourself", () => {
    setSetting(db, "locationLists", [
      { id: "off", name: "Later", active: false, places: [{ kind: "country", code: "ca" }], remote: false },
      { id: "on", name: "Now", active: true, places: [{ kind: "country", code: "es", focus: true }], remote: true },
    ]);
    saveJobsYouWant(db, { ...jobs, places: [{ kind: "country", code: "es", focus: true }, { kind: "city", name: "Ghent", country: "be" }] });
    const lists = getSetting(db, "locationLists");
    expect(lists[0]).toMatchObject({ id: "off", active: false });
    expect(lists[1]).toMatchObject({ name: "Now", remote: false, places: [{ code: "es", focus: true }, { name: "Ghent" }] });
    setSetting(db, "searches", { ...getSetting(db, "searches"), linkedin: { keywords: '"nurse" AND night', perCollect: 8 } });
    saveJobsYouWant(db, { ...jobs, titles: ["Head Nurse"] });
    expect(getSetting(db, "searches").linkedin.keywords).toBe('"nurse" AND night');
  });
});
