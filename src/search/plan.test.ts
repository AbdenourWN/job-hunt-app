import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CliReply, ClaudeRunner } from "@/claude/cli";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { freehireSearchesFor, JobPrefs, keywordsProblem, linkedinKeywordsFor, PrefsDraft, regionsFor } from "./plan";
import { applyPlan, rebuildSearches } from "./save";
import { SEARCH_SYSTEM, suggestSearch } from "./suggest";

const nurse: JobPrefs = { field: "nursing", titles: ["Registered Nurse", "Staff Nurse"], levels: ["junior"], categories: ["healthcare"],
  background: "a nurse with four years on surgical wards", sponsor: "no", home: "de", languages: [{ name: "German", level: "work" }] };

describe("linkedinKeywordsFor", () => {
  it("joins the titles and the level words", () => {
    expect(linkedinKeywordsFor(nurse)).toBe('(junior OR graduate OR "entry level" OR trainee) AND ("Registered Nurse" OR "Staff Nurse")');
  });
  it("leaves the level out for mid-level or none, and drops stray quotes", () => {
    expect(linkedinKeywordsFor({ titles: ['Account "Manager"'], levels: ["middle", "senior"] })).toBe('"Account Manager"');
    expect(linkedinKeywordsFor({ titles: ["Chef", "Sous Chef"], levels: [] })).toBe('("Chef" OR "Sous Chef")');
  });
  it("always writes keywords LinkedIn can take", () => {
    expect(keywordsProblem(linkedinKeywordsFor(nurse))).toBeNull();
    expect(keywordsProblem('("a" OR "b"')).toMatch(/bracket/);
    expect(keywordsProblem('"a OR b')).toMatch(/quote/);
  });
});

describe("freehireSearchesFor", () => {
  it("groups titles by 5 with title-only matches, adds the categories, at your levels", () => {
    const titles = ["A1", "B2", "C3", "D4", "E5", "F6"];
    const s = freehireSearchesFor({ titles, levels: ["senior"], categories: ["finance"] }, { on: false, countries: [] });
    expect(s).toHaveLength(3);
    expect(s[0].params).toEqual({ q: 'title:"A1" OR title:"B2" OR title:"C3" OR title:"D4" OR title:"E5"', seniority: ["senior"] });
    expect(s[1].params.q).toBe('title:"F6"');
    expect(s[2].params).toEqual({ category: ["finance"], seniority: ["senior"] });
  });
  it("adds remote twins open where you search", () => {
    const s = freehireSearchesFor({ titles: ["Nurse"], levels: [], categories: [] }, { on: true, countries: ["de", "gb", "ae"] });
    expect(s).toHaveLength(2);
    expect(s[0].params).toEqual({ q: 'title:"Nurse"' });
    expect(s[1].params).toMatchObject({ work_mode: "remote", regions: ["global", "eu", "uk", "mena", "none"] });
    expect(new Set(s.map((x) => x.name)).size).toBe(2);
  });
  it("maps countries to freehire's regions", () => {
    expect(regionsFor(["us", "jp", "zz"])).toEqual(["global", "north_america", "apac", "none"]);
  });
});

describe("JobPrefs", () => {
  it("needs a title and only freehire's levels and categories", () => {
    expect(JobPrefs.safeParse({ ...nurse, titles: [] }).success).toBe(false);
    expect(JobPrefs.safeParse({ ...nurse, levels: ["mid"] }).success).toBe(false);
    expect(JobPrefs.safeParse({ ...nurse, categories: ["nursing"] }).success).toBe(false);
    expect(JobPrefs.safeParse({ ...nurse, sponsor: null }).success).toBe(false);
    expect(JobPrefs.safeParse({ ...nurse, home: "zz" }).success).toBe(false);
    expect(JobPrefs.safeParse({ ...nurse, languages: [] }).success).toBe(false);
    // The AI helper takes a form that isn't filled in at all.
    expect(PrefsDraft.safeParse({ field: "", titles: [], levels: [] }).success).toBe(true);
    expect(JobPrefs.parse({ ...nurse, field: "  nursing " }).field).toBe("nursing");
  });
});

describe("saving", () => {
  let db: AppDb;
  beforeEach(() => {
    db = openDb(":memory:");
    applyMigrations(db);
  });

  it("saves the wants and the searches, keeping days and pages", () => {
    const before = getSetting(db, "searches");
    applyPlan(db, nurse, linkedinKeywordsFor(nurse));
    const after = getSetting(db, "searches");
    expect(after.days).toBe(before.days);
    expect(after.linkedin.perCollect).toBe(before.linkedin.perCollect);
    expect(after.linkedin.keywords).toContain('"Registered Nurse"');
    expect(after.freehire.map((s) => s.params.q ?? s.params.category)).toContainEqual('title:"Registered Nurse" OR title:"Staff Nurse"');
    expect(getSetting(db, "jobPrefs")).toEqual(nurse);
  });

  it("rebuilds only when you have wants", () => {
    const sample = getSetting(db, "searches");
    rebuildSearches(db);
    expect(getSetting(db, "searches")).toEqual(sample);
    applyPlan(db, nurse, "nurse");
    rebuildSearches(db);
    expect(getSetting(db, "searches").linkedin.keywords).toBe("nurse");
  });
});

describe("suggestSearch", () => {
  let db: AppDb;
  beforeEach(() => {
    db = openDb(":memory:");
    applyMigrations(db);
    setSetting(db, "searchModel", "claude-sonnet-4-6");
  });

  const answered = (answer: unknown): CliReply => ({
    json: { type: "result", subtype: "success", is_error: false, result: JSON.stringify(answer), structured_output: answer, total_cost_usd: 0.01, usage: { input_tokens: 2000, output_tokens: 120 }, modelUsage: {} },
    output: "",
    code: 0,
    durationMs: 900,
  });

  it("sends the files and cleans the titles", async () => {
    const runner = vi.fn<ClaudeRunner>(async () =>
      answered({ field: "nursing", titles: [" Registered  Nurse ", "Registered Nurse", "x", "Pflegefachkraft"], levels: ["junior", "junior"], categories: ["healthcare"], note: "Two placements on wards.", background: " a graduate nurse ", languages: [{ name: "german", level: "work" }, { name: "Klingon", level: "work" }], home: "DE", sponsor: null }),
    );
    const a = await suggestSearch(db, { profile: "Test Person, nurse", cv: '{"name":"Test Person"}' }, { titles: ["Nurse"] }, runner);
    expect(a.titles).toEqual(["Registered Nurse", "Pflegefachkraft"]);
    expect(a.levels).toEqual(["junior"]);
    expect(a).toMatchObject({ background: "a graduate nurse", languages: [{ name: "German", level: "work" }], home: "de", sponsor: null });
    const [args, prompt] = runner.mock.calls[0];
    expect(prompt).toContain("Test Person, nurse");
    expect(prompt).toContain('["Nurse"]');
    expect(args[args.indexOf("--model") + 1]).toBe("claude-sonnet-4-6");
    expect(SEARCH_SYSTEM.split("categories:")[0]).not.toMatch(/software|graduate/i);
  });

  it("refuses an answer with no usable title", async () => {
    const runner = vi.fn<ClaudeRunner>(async () => answered({ field: "x", titles: ["a"], levels: [], categories: [], note: "", background: "", languages: [], home: null, sponsor: null }));
    await expect(suggestSearch(db, { profile: "p", cv: "{}" }, {}, runner)).rejects.toThrow(/no job titles/);
  });
});
