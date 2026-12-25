import { beforeEach, describe, expect, it } from "vitest";
import { draftAverage, draftCostLabel } from "./activity";
import { applyMigrations, openDb, type AppDb } from "./client";
import { jobsById } from "./drafts";
import { inboxJobs, lastCollectId } from "./inbox";
import { finishRun, queueRun, takeNextRun } from "./runs";
import { claudeCalls, jobs, type FitResult } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

const fit = (score: number): FitResult => ({ score, skills: score, level: score, direction: score, reasons: [], gaps: [], dealBreaker: null, model: "test", at: "2026-11-01T10:00:00Z" });

/** A made-up job in the Inbox; returns its id. */
function job(title: string, over: { score?: number; foundByRun?: number } = {}) {
  return db
    .insert(jobs)
    .values({ key: `acme|${title}|pt`, source: "web", sourceId: title, url: `https://example.com/${title}`, title, company: "Acme", stage: over.score === undefined ? "checked" : "scored", fit: over.score === undefined ? null : fit(over.score), foundByRun: over.foundByRun ?? null })
    .returning({ id: jobs.id })
    .get().id;
}

/** A collect that ran and ended. */
function collect() {
  const id = queueRun(db, "collect");
  takeNextRun(db);
  finishRun(db, id, "done", "collected");
  return id;
}

describe("drafting many jobs at once", () => {
  it("drafts the picked jobs best score first, the unscored last", () => {
    const ids = [job("Sixty", { score: 60 }), job("Unscored"), job("Ninety", { score: 90 }), job("Seventy-five", { score: 75 })];
    expect(jobsById(db, ids).map((j) => j.title)).toEqual(["Ninety", "Seventy-five", "Sixty", "Unscored"]);
  });

  it("filters the Inbox to the jobs the last collect found first", () => {
    const older = collect();
    job("Old find", { score: 80, foundByRun: older });
    const last = collect();
    job("New find", { score: 85, foundByRun: last });
    job("Added by you", { score: 75 });
    // A collect still waiting in the queue isn't the last one yet.
    queueRun(db, "collect");
    expect(lastCollectId(db)).toBe(last);
    const fresh = inboxJobs(db, { fresh: true }, 70);
    expect([...fresh.best, ...fresh.below, ...fresh.waiting].map((j) => j.title)).toEqual(["New find"]);
  });

  it("estimates a draft from your last ones that worked", () => {
    expect(draftAverage(db)).toBeNull();
    expect(draftCostLabel(db)).toBe("about $0.05");
    const call = (costUsd: number, durationMs: number, ok = true) =>
      db.insert(claudeCalls).values({ purpose: "draft", model: "claude-sonnet-4-6", startedAt: "2026-11-02T10:00:00Z", durationMs, costUsd, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, ok }).run();
    call(0.06, 60_000);
    call(0.1, 80_000);
    call(0.9, 5_000, false);
    expect(draftAverage(db)).toEqual({ usd: 0.08, secs: 70 });
    expect(draftCostLabel(db)).toBe("about $0.08");
  });
});
