import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { freehireSearches, type LocationList } from "@/sources/locations";
import { devSearches } from "@/sources/fakes";
import { DEFAULT_SEARCHES as DEFAULT } from "@/sources/searches";
import type { Searches } from "@/sources/types";
import { applyMigrations, openDb, type AppDb } from "./client";
import { getSetting, setSetting } from "./settings";

const JUNIOR_TITLES = "title:junior OR title:graduate OR title:entry OR title:trainee";
const REMOTE = { work_mode: "remote", regions: ["eu", "uk", "mena", "africa", "global", "none"] };

/** The freehire searches as a Settings save kept them before the AI and developer ones: the list no screen changes. */
const BEFORE: Searches["freehire"] = [
  { name: "backend, junior", params: { category: "backend", seniority: "junior" } },
  { name: "backend, junior titles", params: { q: JUNIOR_TITLES, category: "backend" } },
  { name: "full-stack, junior", params: { category: "fullstack", seniority: "junior" } },
  { name: "full-stack, junior titles", params: { q: JUNIOR_TITLES, category: "fullstack" } },
  { name: "software engineering, junior", params: { category: "software_engineering", seniority: "junior" } },
  { name: "software engineering, junior titles", params: { q: JUNIOR_TITLES, category: "software_engineering" } },
  {
    name: "graduate programmes",
    params: { q: 'title:"graduate software" OR title:"junior software" OR title:"graduate programme" OR title:"graduate program" OR title:"trainee software"' },
  },
  { name: "remote, junior", params: { category: ["backend", "fullstack"], seniority: "junior", ...REMOTE } },
  { name: "remote, junior titles", params: { q: JUNIOR_TITLES, category: ["backend", "fullstack"], ...REMOTE } },
];
const KEYWORDS_BEFORE = '(junior OR graduate OR "entry level" OR "new grad") AND ("software engineer" OR backend OR "full stack")';

/** The SQL files that bring a saved copy of the searches up to date, in order. */
const upgrade = (db: AppDb) => {
  for (const file of ["0015_ai_searches.sql", "0016_developer_searches.sql"]) db.$client.exec(readFileSync(path.join(process.cwd(), "drizzle", file), "utf8"));
};

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("the searches", () => {
  it("search freehire's AI engineering jobs like the backend ones, remote ones too", () => {
    const ai = devSearches.freehire.filter((s) => [s.params.category].flat().includes("ai_engineering"));
    expect(ai.map((s) => s.name)).toEqual(["AI engineering, junior", "AI engineering, junior titles", "remote, junior", "remote, junior titles"]);
    expect(ai[0].params).toEqual({ category: "ai_engineering", seniority: "junior" });
    expect(ai[1].params).toEqual({ q: JUNIOR_TITLES, category: "ai_engineering" });
  });

  it("search developer titles at junior level, in any category, and jobs with no level in a focus country", () => {
    const developer = devSearches.freehire.find((s) => s.name === "developer, junior")!;
    expect(developer.params).toEqual({ q: "title:developer", seniority: "junior" });
    const lists: LocationList[] = [{ id: "mine", name: "Mine", active: true, remote: false, places: [{ kind: "country", code: "de", focus: true }] }];
    expect(freehireSearches([developer], lists, { unstated: true })).toEqual([
      { name: "developer, junior · Germany", params: { q: "title:developer", seniority: "junior", seniority_include_unspecified: "true", countries: ["DE"] }, pages: 5 },
    ]);
  });

  it("ask LinkedIn for developers too, still at junior level", () => {
    expect(devSearches.linkedin.keywords).toBe('(junior OR graduate OR "entry level" OR "new grad") AND ("software engineer" OR developer OR backend OR "full stack")');
  });
});

describe("a saved copy of the searches", () => {
  it("takes the new freehire searches and LinkedIn words, keeping the days and places a collect you chose", () => {
    setSetting(db, "searches", { days: 10, freehire: BEFORE, linkedin: { keywords: KEYWORDS_BEFORE, perCollect: 6 } });
    upgrade(db);
    expect(getSetting(db, "searches")).toEqual({ days: 10, freehire: devSearches.freehire, linkedin: { keywords: devSearches.linkedin.keywords, perCollect: 6 } });
  });

  it("keeps LinkedIn words you wrote yourself", () => {
    setSetting(db, "searches", { days: 14, freehire: BEFORE, linkedin: { keywords: '"AI engineer" AND junior', perCollect: 8 } });
    upgrade(db);
    expect(getSetting(db, "searches")).toEqual({ days: 14, freehire: devSearches.freehire, linkedin: { keywords: '"AI engineer" AND junior', perCollect: 8 } });
  });

  it("isn't made when the searches were never saved: they stay the defaults", () => {
    upgrade(db);
    expect(db.$client.prepare("select count(*) n from settings where key = 'searches'").get()).toEqual({ n: 0 });
    expect(getSetting(db, "searches")).toEqual(DEFAULT);
  });
});
