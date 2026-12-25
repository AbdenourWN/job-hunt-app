import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "./client";
import { saveDraft } from "./drafts";
import { inboxJobs, jobCounts } from "./inbox";
import { dropByYou, finishChecks, restoreJob, saveFit } from "./jobs";
import { finishRun, liveRuns, queueRun, takeNextRun } from "./runs";
import { jobs, type FitResult, type JobStage } from "./schema";

let db: AppDb;

const fit = (score: number): FitResult => ({ score, skills: score, level: score, direction: score, reasons: [], gaps: [], dealBreaker: null, model: "test", at: "2026-11-01T10:00:00Z" });

/** Saves a made-up job; returns its id. */
function job(title: string, over: { stage?: JobStage; score?: number; countries?: string[]; workMode?: "remote" | "hybrid" | "onsite"; postedAt?: string; company?: string } = {}) {
  return db
    .insert(jobs)
    .values({
      key: `acme|${title}|pt`,
      source: "freehire",
      sourceId: title,
      url: `https://example.com/${encodeURIComponent(title)}`,
      title,
      company: over.company ?? "Acme",
      location: null,
      countries: over.countries ?? ["pt"],
      workMode: over.workMode ?? null,
      postedAt: over.postedAt ?? "2026-10-30T10:00:00Z",
      stage: over.stage ?? (over.score === undefined ? "new" : "scored"),
      fit: over.score === undefined ? null : fit(over.score),
    })
    .returning({ id: jobs.id })
    .get().id;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("the Inbox", () => {
  it("groups jobs in play: best first above the draft score, the rest below, then the unscored newest first", () => {
    job("Backend 72", { score: 72 });
    job("Backend 91", { score: 91 });
    job("Backend 40", { score: 40 });
    job("Old new one", { postedAt: "2026-10-20T10:00:00Z" });
    job("Checked one", { stage: "checked", postedAt: "2026-10-31T10:00:00Z" });
    job("Drafted one", { stage: "drafted", score: 95 });
    job("Dropped one", { stage: "dropped", score: 88 });

    const inbox = inboxJobs(db, {}, 70);
    expect(inbox.best.map((j) => j.title)).toEqual(["Backend 91", "Backend 72"]);
    expect(inbox.below.map((j) => j.title)).toEqual(["Backend 40"]);
    expect(inbox.waiting.map((j) => j.title)).toEqual(["Checked one", "Old new one"]);
    expect(jobCounts(db, 70)).toEqual({ best: 2, below: 1, waiting: 2, drafted: 1, dropped: 1, applications: 0 });
  });

  it("filters by words in the title or company, country, work mode and lowest score", () => {
    job("Python Engineer", { score: 80, countries: ["de"], workMode: "remote" });
    job("Java Developer", { score: 75, countries: ["pt"], workMode: "hybrid", company: "Beta Python Labs" });
    job("Python Intern", { countries: ["de"] });

    const titles = (filters: Parameters<typeof inboxJobs>[1]) => {
      const inbox = inboxJobs(db, filters, 70);
      return [...inbox.best, ...inbox.below, ...inbox.waiting].map((j) => j.title);
    };
    expect(titles({ q: "python" })).toEqual(["Python Engineer", "Java Developer", "Python Intern"]);
    expect(titles({ q: "python engineer" })).toEqual(["Python Engineer"]);
    expect(titles({ country: "de" })).toEqual(["Python Engineer", "Python Intern"]);
    expect(titles({ mode: "hybrid" })).toEqual(["Java Developer"]);
    // A lowest score hides the jobs not scored yet.
    expect(titles({ min: 78 })).toEqual(["Python Engineer"]);
    expect(inboxJobs(db, { country: "pt" }, 70).countries).toEqual(["de", "pt"]);
  });
});

describe("dropping a job yourself", () => {
  it("moves it to dropped with your reason, from any stage, once", () => {
    const id = job("Backend 91", { stage: "drafted", score: 91 });
    expect(dropByYou(db, id, "Wrong stack: all Java")).toBe(true);
    expect(db.select().from(jobs).get()).toMatchObject({ stage: "dropped", droppedBy: "you", dropReason: "Wrong stack: all Java" });
    expect(dropByYou(db, id, "Again")).toBe(false);
  });

  it("keeps it dropped when a draft of it finishes afterwards", () => {
    const id = job("Backend 91", { score: 91 });
    dropByYou(db, id, "Not interested");
    saveDraft(db, { jobId: id, cv: { summary: "x", lines: {}, skills: {} }, letter: { company: "Acme", role: "x", greeting: "x", paragraphs: ["x"] }, answers: [], keywords: [], flags: [], model: "test" });
    expect(db.select().from(jobs).get()).toMatchObject({ stage: "dropped", droppedBy: "you" });
  });
});

describe("restoring a job", () => {
  const row = (id: number) => db.select().from(jobs).where(eq(jobs.id, id)).get()!;

  it("puts it back where it was, and nothing automatic drops it again", () => {
    const scored = job("Scored then dropped", { score: 72 });
    dropByYou(db, scored, "Not interested");
    expect(restoreJob(db, scored)).toBe(true);
    expect(row(scored)).toMatchObject({ stage: "scored", droppedBy: null, dropReason: null, keptByYou: true });
    expect(restoreJob(db, scored)).toBe(false);

    const fresh = job("Dropped by the checks", { stage: "dropped" });
    db.update(jobs).set({ droppedBy: "check", dropReason: "Senior title", checkedAt: "2026-11-01T10:00:00Z" }).where(eq(jobs.id, fresh)).run();
    restoreJob(db, fresh);
    expect(row(fresh).stage).toBe("checked");

    // The checks and the fit check report on a kept job, but don't drop it.
    finishChecks(db, fresh, [{ rule: "senior", effect: "drop", label: "Senior title", evidence: "Senior Engineer" }]);
    expect(row(fresh)).toMatchObject({ stage: "checked", droppedBy: null, checks: [{ effect: "drop", label: "Senior title" }] });
    saveFit(db, fresh, { ...fit(40), dealBreaker: "Needs German" });
    expect(row(fresh)).toMatchObject({ stage: "scored", fit: { dealBreaker: "Needs German" } });
  });

  it("brings a drafted job back to drafted", () => {
    const id = job("Drafted then dropped", { score: 91 });
    saveDraft(db, { jobId: id, cv: { summary: "x", lines: {}, skills: {} }, letter: { company: "Acme", role: "x", greeting: "x", paragraphs: ["x"] }, answers: [], keywords: [], flags: [], model: "test" });
    dropByYou(db, id, "Other");
    restoreJob(db, id);
    expect(row(id).stage).toBe("drafted");
  });
});

describe("the live strip", () => {
  it("shows runs going on, oldest first, then runs that just ended", () => {
    const old = queueRun(db, "collect");
    takeNextRun(db);
    finishRun(db, old, "done", "5 new jobs");
    const running = queueRun(db, "check");
    takeNextRun(db);
    const queued = queueRun(db, "fit");

    expect(liveRuns(db).map((r) => r.id)).toEqual([running, queued, old]);
    // 30 seconds later the ended one is gone.
    expect(liveRuns(db, 20_000, new Date(Date.now() + 30_000)).map((r) => r.id)).toEqual([running, queued]);
  });
});
