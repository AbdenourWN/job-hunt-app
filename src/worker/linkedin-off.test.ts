import { readFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { jobs, runs } from "@/db/schema";
import { getSetting, setSetting } from "@/db/settings";
import { Pacer } from "@/lib/pacer";
import { europeLists, fakeFetch, freehireJob, json } from "@/sources/fakes";
import { checkHandler } from "./check";
import { collectHandler, type SourceDeps } from "./collect";
import { freshnessHandler } from "./freshness";
import { tick } from "./loop";

let db: AppDb;
const deps = (fetcher: typeof fetch): SourceDeps => ({ fetcher, linkedInPacer: new Pacer(0, 0), freehirePacer: new Pacer(0, 0), linkedInWaits: [] });
const summary = (kind: string) => db.select().from(runs).where(eq(runs.kind, kind)).all().at(-1)!.summary;
const linkedInJob = { key: "acme|analyst|nl", source: "linkedin", sourceId: "1", url: "https://www.linkedin.com/jobs/view/1", title: "Junior Analyst", company: "Acme", countries: ["nl"] } as const;
const upgrade = () => db.$client.exec(readFileSync(path.join(process.cwd(), "drizzle", "0026_linkedin_switch.sql"), "utf8"));

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "locationLists", europeLists);
  setSetting(db, "searches", { days: 14, freehire: [{ name: "analyst", params: {} }], linkedin: { keywords: "analyst", perCollect: 8 } });
});

describe("LinkedIn", () => {
  it("is off for a new install, and a collect asks freehire only", async () => {
    expect(getSetting(db, "linkedInOn")).toBe(false);
    const { fetcher, asked } = fakeFetch([["freehire.me", json({ data: [freehireJob()] })]]);
    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((u) => u.includes("linkedin"))).toEqual([]);
    expect(summary("collect")).toContain("LinkedIn is off");
  });

  it("isn't read by the check or the freshness run while it's off: its jobs wait", async () => {
    db.insert(jobs).values({ ...linkedInJob, countries: ["nl"], stage: "new" }).run();
    const { fetcher, asked } = fakeFetch([]);
    queueRun(db, "check");
    await tick(db, { check: checkHandler(deps(fetcher)) });
    expect(summary("check")).toContain("1 LinkedIn job wait for the next check (LinkedIn is off in Settings)");
    db.update(jobs).set({ stage: "drafted", firstSeenAt: "2026-01-01T00:00:00Z" }).run();
    queueRun(db, "freshness");
    await tick(db, { freshness: freshnessHandler({ ...deps(fetcher), freehireStatusPacer: new Pacer(0, 0) }) });
    expect(summary("freshness")).toContain("1 job looked at");
    expect(asked).toEqual([]);
  });

  it("stays on for an install that already collected from it, and a choice you made stands", () => {
    upgrade();
    expect(getSetting(db, "linkedInOn")).toBe(false);
    db.insert(jobs).values({ ...linkedInJob, countries: ["nl"], stage: "new" }).run();
    upgrade();
    expect(getSetting(db, "linkedInOn")).toBe(true);
    setSetting(db, "linkedInOn", false);
    upgrade();
    expect(getSetting(db, "linkedInOn")).toBe(false);
  });
});
