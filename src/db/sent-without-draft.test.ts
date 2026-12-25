import { beforeEach, describe, expect, it } from "vitest";
import type { FoundJob } from "@/sources/types";
import { addStep, applicationOf } from "./applications";
import { applyMigrations, openDb, type AppDb } from "./client";
import { jobsToDraft } from "./drafts";
import { inboxJobs, jobCounts } from "./inbox";
import { finishChecks, getJob, markSent, mergeDuplicates, saveFit, saveFound, stageCounts } from "./jobs";
import { jobs, type FitResult } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

const found = (title: string): FoundJob => ({
  source: "freehire",
  sourceId: title,
  url: `https://jobs.example.com/${encodeURIComponent(title)}`,
  title,
  company: "Acme",
  location: "Berlin",
  countries: ["de"],
  cities: ["Berlin"],
  workMode: null,
  seniority: null,
  postedAt: null,
  description: "We build APIs.",
  details: {},
});

const fit = (score: number, dealBreaker: string | null = null): FitResult => ({ score, skills: score, level: score, direction: score, reasons: [], gaps: [], dealBreaker, model: "test", at: new Date().toISOString() });

/** A job a search found and nothing has looked at yet. */
function fresh(title = "Backend Engineer") {
  saveFound(db, found(title), null);
  return db.select().from(jobs).orderBy(jobs.id).all().pop()!.id;
}

/** A job scored 80, waiting in the Inbox with no draft. */
function scored(title?: string) {
  const id = fresh(title);
  finishChecks(db, id, []);
  saveFit(db, id, fit(80));
  return id;
}

const inboxIds = () => inboxJobs(db, {}, 70).best.map((j) => j.id);
const toDraftIds = () => jobsToDraft(db, 70).map((j) => j.id);

describe("a job you sent yourself with no draft", () => {
  it("is tracked in Applications like any other, moves included", () => {
    const id = scored();
    markSent(db, id, true);

    expect(applicationOf(db, id)).toMatchObject({ stage: "sent", draft: undefined });
    addStep(db, id, { stage: "interview", note: null, day: null });
    expect(applicationOf(db, id).stage).toBe("interview");
    expect(jobCounts(db, 70).applications).toBe(1);
  });

  it("leaves the Inbox and its counts", () => {
    const id = scored();
    expect(inboxIds()).toEqual([id]);
    expect(jobCounts(db, 70).best).toBe(1);

    markSent(db, id, true);

    expect(inboxIds()).toEqual([]);
    expect(jobCounts(db, 70).best).toBe(0);
    expect(stageCounts(db)).toEqual({});
  });

  it("is never drafted by itself", () => {
    const id = scored();
    expect(toDraftIds()).toEqual([id]);
    markSent(db, id, true);
    expect(toDraftIds()).toEqual([]);
  });

  it("isn't dropped by a free check or the fit check, which still report on it", () => {
    const id = fresh();
    markSent(db, id, true);

    finishChecks(db, id, [{ rule: "place", effect: "drop", label: "Outside your places", evidence: null }]);
    expect(getJob(db, id)).toMatchObject({ stage: "checked", droppedBy: null });

    saveFit(db, id, fit(30, "Needs German"));
    expect(getJob(db, id)).toMatchObject({ stage: "scored", droppedBy: null, fit: { dealBreaker: "Needs German" } });
  });

  it("isn't dropped as a duplicate", () => {
    const row = (key: string, title: string) => ({ key, source: "freehire" as const, sourceId: key, url: `https://jobs.example.com/${key}`, title, company: "Acme" });
    db.insert(jobs).values([row("acme|junior java developer|de", "Junior Java Developer"), row("acme|junior java developer growth|de", "Junior Java Developer Growth")]).run();
    const reworded = db.select().from(jobs).orderBy(jobs.id).all()[1].id;
    markSent(db, reworded, true);

    expect(mergeDuplicates(db)).toEqual([]);
    expect(getJob(db, reworded)?.stage).toBe("new");
  });

  it("goes back to the Inbox as it was when you take it back", () => {
    const id = scored();
    markSent(db, id, true);
    markSent(db, id, false);

    expect(inboxIds()).toEqual([id]);
    expect(toDraftIds()).toEqual([id]);
    expect(getJob(db, id)).toMatchObject({ keptByYou: false, sentAt: null });
    expect(applicationOf(db, id)).toBeUndefined();
  });
});
