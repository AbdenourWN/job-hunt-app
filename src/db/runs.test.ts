import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "./client";
import { countRuns, latestRuns } from "./activity";
import { countOfKind, finishRun, queueRun, recentRuns, requestStop, resumeInterrupted, setProgress, stopWanted, takeNextRun } from "./runs";
import { runs } from "./schema";

let db: AppDb;
const row = (id: number) => db.select().from(runs).where(eq(runs.id, id)).get()!;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("runs", () => {
  it("are taken oldest first, each one once", () => {
    const first = queueRun(db, "collect");
    const second = queueRun(db, "fit", { best: 5 });

    const a = takeNextRun(db);
    expect(a).toMatchObject({ id: first, kind: "collect", status: "running", params: {} });
    expect(a?.startedAt).toBeTruthy();
    expect(takeNextRun(db)).toMatchObject({ id: second, params: { best: 5 } });
    expect(takeNextRun(db)).toBeNull();
  });

  it("keep their progress and end with a summary or an error", () => {
    const id = queueRun(db, "fit");
    takeNextRun(db);
    setProgress(db, id, { done: 30, total: 120, label: "Scoring jobs" });
    expect(row(id).progress).toEqual({ done: 30, total: 120, label: "Scoring jobs" });

    finishRun(db, id, "done", "120 jobs scored");
    expect(row(id)).toMatchObject({ status: "done", summary: "120 jobs scored", error: null });

    const broken = queueRun(db, "fit");
    takeNextRun(db);
    finishRun(db, broken, "failed", "Claude did not answer");
    expect(row(broken)).toMatchObject({ status: "failed", error: "Claude did not answer", summary: null });
    expect(row(broken).finishedAt).toBeTruthy();
  });

  it("stop at once while queued, and after the current item while running", () => {
    const waiting = queueRun(db, "collect");
    expect(requestStop(db, waiting)).toBe(true);
    expect(row(waiting).status).toBe("stopped");
    expect(takeNextRun(db)).toBeNull();

    const going = queueRun(db, "fit");
    takeNextRun(db);
    expect(stopWanted(db, going)).toBe(false);
    expect(requestStop(db, going)).toBe(true);
    expect(row(going).status).toBe("running");
    expect(stopWanted(db, going)).toBe(true);

    finishRun(db, going, "stopped", "Stopped after 3 jobs");
    expect(requestStop(db, going)).toBe(false);
  });

  it("left running by a stopped worker go back to the front of the queue", () => {
    const interrupted = queueRun(db, "fit");
    const stopping = queueRun(db, "draft");
    const later = queueRun(db, "collect");
    takeNextRun(db);
    takeNextRun(db);
    requestStop(db, stopping);

    expect(resumeInterrupted(db)).toBe(1);
    expect(row(stopping).status).toBe("stopped");
    expect(takeNextRun(db)?.id).toBe(interrupted);
    expect(takeNextRun(db)?.id).toBe(later);
  });
});

describe("pages of runs", () => {
  it("reads one page at a time, newest first, and counts them all", () => {
    const ids = Array.from({ length: 30 }, (_, i) => queueRun(db, i % 3 ? "add" : "collect"));
    expect(countRuns(db)).toBe(30);
    expect(latestRuns(db, 25, 25).map((r) => r.id)).toEqual(ids.slice(0, 5).reverse());
    expect(countOfKind(db, "add")).toBe(20);
    expect(recentRuns(db, "add", 10, 10).map((r) => r.kind)).toEqual(Array(10).fill("add"));
    expect(recentRuns(db, "add", 10, 20)).toEqual([]);
  });
});
