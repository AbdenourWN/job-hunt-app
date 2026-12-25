import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { addStep, applications, removeStep, stepsOf } from "./applications";
import { applyMigrations, openDb, type AppDb } from "./client";
import { jobCounts } from "./inbox";
import { markSent } from "./jobs";
import { jobs } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

/** A drafted job, sent on this day when one is given. */
function job(title: string, sentAt?: string) {
  const id = db.insert(jobs).values({ key: `acme|${title}|pt`, source: "web", sourceId: title, url: `https://example.com/${title}`, title, company: "Acme", stage: "drafted" }).returning({ id: jobs.id }).get().id;
  if (sentAt) db.update(jobs).set({ sentAt }).where(eq(jobs.id, id)).run();
  return id;
}

describe("applications", () => {
  it("start when you send one, move with each step, and a note alone doesn't move them", () => {
    const a = job("Backend");
    expect(applications(db)).toEqual([]);
    expect(() => addStep(db, a, { stage: "heard", note: null, day: null })).toThrow(/Sent it myself/);

    markSent(db, a, true);
    expect(applications(db).map((x) => x.stage)).toEqual(["sent"]);
    addStep(db, a, { stage: "heard", note: "The recruiter wrote", day: null });
    const interview = addStep(db, a, { stage: "interview", note: null, day: "2026-11-12" });
    addStep(db, a, { stage: null, note: "Prepare the system design part", day: null });
    expect(applications(db)[0]).toMatchObject({ stage: "interview", quiet: false });
    expect(stepsOf(db, a).map((s) => s.stage)).toEqual(["heard", "interview", null]);

    // Taking a move back out leaves the one before it.
    removeStep(db, interview);
    expect(applications(db)[0].stage).toBe("heard");
  });

  it("say when nothing was heard for three weeks, and put the latest activity first", () => {
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const old = job("Old one", daysAgo(30));
    job("Fresh one", daysAgo(2));
    job("Not sent");
    expect(applications(db).map((x) => [x.job.title, x.quiet])).toEqual([
      ["Fresh one", false],
      ["Old one", true],
    ]);
    // Hearing back ends the quiet, and the step, made now, makes it the latest.
    addStep(db, old, { stage: "heard", note: null, day: null });
    expect(applications(db).map((x) => [x.job.title, x.quiet])).toEqual([
      ["Old one", false],
      ["Fresh one", false],
    ]);
  });

  it("are counted in the menu until they're rejected, and leave Review's count once sent", () => {
    const a = job("One", "2026-11-01T10:00:00Z");
    const b = job("Two", "2026-11-02T10:00:00Z");
    job("Three");
    addStep(db, b, { stage: "rejected", note: null, day: null });
    expect(jobCounts(db, 70)).toMatchObject({ drafted: 1, applications: 1 });
    // A note after the rejection doesn't reopen it.
    addStep(db, b, { stage: null, note: "Asked for feedback", day: null });
    expect(jobCounts(db, 70).applications).toBe(1);
    addStep(db, a, { stage: "offer", note: null, day: null });
    expect(jobCounts(db, 70).applications).toBe(1);
  });
});
