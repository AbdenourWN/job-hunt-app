import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { queueRun, requestStop, takeNextRun } from "@/db/runs";
import { runs } from "@/db/schema";
import { MustWait } from "@/lib/must-wait";
import { tick, type Handler } from "./loop";

let db: AppDb;
const row = (id: number) => db.select().from(runs).where(eq(runs.id, id)).get()!;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("tick", () => {
  it("does nothing when no run is queued", async () => {
    expect(await tick(db, {})).toBe(false);
  });

  it("gives the run to its handler and saves the summary", async () => {
    const seen: number[] = [];
    const handlers: Record<string, Handler> = {
      count: async ({ run, progress }) => {
        for (let i = 1; i <= 3; i++) {
          progress(i, 3, "Counting");
          seen.push(i);
        }
        return `Counted to 3 for run ${run.id}`;
      },
    };
    const id = queueRun(db, "count");

    expect(await tick(db, handlers)).toBe(true);
    expect(seen).toEqual([1, 2, 3]);
    expect(row(id)).toMatchObject({ status: "done", summary: `Counted to 3 for run ${id}`, progress: { done: 3, total: 3, label: "Counting" } });
  });

  it("fails a run whose handler throws, or that no handler does", async () => {
    const broken = queueRun(db, "broken");
    const unknown = queueRun(db, "unknown");
    const handlers: Record<string, Handler> = {
      broken: async () => {
        throw new Error("The job site did not answer");
      },
    };

    await tick(db, handlers);
    await tick(db, handlers);
    expect(row(broken)).toMatchObject({ status: "failed", error: "The job site did not answer" });
    expect(row(unknown)).toMatchObject({ status: "failed", error: 'The worker has no "unknown" runs.' });
  });

  it("ends a run as stopped when Stop is pressed while it works", async () => {
    const handlers: Record<string, Handler> = {
      long: async ({ run, stopWanted }) => {
        let done = 0;
        for (let i = 0; i < 10 && !stopWanted(); i++) {
          done++;
          if (done === 2) requestStop(db, run.id);
        }
        return `${done} items done`;
      },
    };
    const id = queueRun(db, "long");

    await tick(db, handlers);
    expect(row(id)).toMatchObject({ status: "stopped", summary: "2 items done" });
  });

  it("puts a run that must wait back in the queue until then, keeping its progress", async () => {
    const until = new Date(Date.now() + 3 * 3600_000);
    const handlers: Record<string, Handler> = {
      fit: async ({ progress }) => {
        progress(45, 300, "Scoring jobs");
        throw new MustWait("Your Claude usage limit is reached", until);
      },
    };
    const id = queueRun(db, "fit");

    await tick(db, handlers);
    expect(row(id)).toMatchObject({
      status: "queued",
      startedAt: null,
      waitUntil: until.toISOString(),
      progress: { done: 45, total: 300, label: "Your Claude usage limit is reached" },
    });
    expect(takeNextRun(db)).toBeNull();
    expect(takeNextRun(db, new Date(until.getTime() + 1000))).toMatchObject({ id, status: "running", waitUntil: null });
  });

  it("ends a run that must wait as stopped when Stop was pressed", async () => {
    const handlers: Record<string, Handler> = {
      fit: async ({ run }) => {
        requestStop(db, run.id);
        throw new MustWait("Your Claude usage limit is reached", new Date(Date.now() + 3600_000));
      },
    };
    const id = queueRun(db, "fit");

    await tick(db, handlers);
    expect(row(id)).toMatchObject({ status: "stopped", waitUntil: null });
  });
});
