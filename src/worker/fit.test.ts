import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { finishChecks, markSent, saveFound } from "@/db/jobs";
import { queueRun, takeNextRun } from "@/db/runs";
import { claudeCalls, jobs, notifications, runs } from "@/db/schema";
import { AUTO_TASKS, setSetting } from "@/db/settings";
import { europeLists, freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { fitHandler } from "./fit";
import { tick } from "./loop";

let db: AppDb;
let dir: string;

/** A fake Claude that scores every job it is shown, from the numbers in the prompt; `skip` leaves some out. */
const fakeClaude = (answer: (n: number) => Record<string, unknown> | null) =>
  vi.fn<ClaudeRunner>(async (_args, prompt) => {
    const numbers = [...prompt.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1]));
    const jobsAnswer = numbers.map(answer).filter(Boolean);
    return {
      json: { type: "result", subtype: "success", is_error: false, structured_output: { jobs: jobsAnswer }, total_cost_usd: 0.03, usage: { input_tokens: 5000, output_tokens: 900 } },
      output: "",
      code: 0,
      durationMs: 20_000,
    };
  });

const score = (n: number) => ({ n, skills: 80, level: 70, direction: 60, dealBreaker: null, reasons: ["Python and FastAPI match"], gaps: ["No Kubernetes"] });

function addCheckedJobs(count: number) {
  for (let i = 1; i <= count; i++) {
    saveFound(db, toFoundJob(freehireJob({ public_slug: `j${i}`, title: `Junior Backend Engineer ${i}`, url: `https://example.com/${i}` })), null);
  }
  for (const j of db.select().from(jobs).all()) finishChecks(db, j.id, []);
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "locationLists", europeLists);
  setSetting(db, "linkedInOn", true);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer.", "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("the fit run", () => {
  it("pays nothing to score a job you already sent", async () => {
    addCheckedJobs(2);
    const [sent] = db.select().from(jobs).orderBy(jobs.id).all();
    markSent(db, sent.id, true);
    const claude = fakeClaude(score);
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(claude) });

    expect(claude).toHaveBeenCalledOnce();
    expect(claude.mock.calls[0][1]).not.toContain(sent.title);
    expect(db.select().from(jobs).where(eq(jobs.id, sent.id)).get()).toMatchObject({ stage: "checked", fit: null });
  });

  it("scores the checked jobs 15 per request and records each request", async () => {
    addCheckedJobs(20);
    const claude = fakeClaude(score);
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(claude) });

    expect(claude).toHaveBeenCalledTimes(2);
    const [args, firstPrompt] = claude.mock.calls[0];
    expect(args[args.indexOf("--model") + 1]).toBe("claude-sonnet-4-6");
    expect(args[args.indexOf("--effort") + 1]).toBe("low");
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("Test Person, graduate software engineer.");
    expect(firstPrompt).toMatch(/^Score these 15 jobs\./);
    expect(claude.mock.calls[1][1]).toMatch(/^Score these 5 jobs\./);

    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "20 scored, 0 dropped for a deal-breaker. Drafts queued for the best ones" });
    const scored = db.select().from(jobs).all();
    expect(scored.every((j) => j.stage === "scored")).toBe(true);
    expect(scored[0].fit).toMatchObject({ score: 70, skills: 80, level: 70, direction: 60, reasons: ["Python and FastAPI match"], gaps: ["No Kubernetes"], model: "claude-sonnet-4-6" });
    expect(db.select().from(claudeCalls).all()).toHaveLength(2);
    expect(db.select().from(notifications).all()).toMatchObject([{ kind: "fits", title: "20 jobs scored 70 or more", href: "/?tab=best" }]);
    expect(db.select().from(notifications).get()?.body).toMatch(/^Best: Junior Backend Engineer \d+ at Acme \(70\)$/);
  });

  it("scores every scored job again when asked, but not drafted ones, and never one twice when it carries on", async () => {
    // No drafts by themselves, so each tick takes the fit run.
    setSetting(db, "draftsPerDay", 0);
    addCheckedJobs(3);
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(fakeClaude(score)) });
    // Scored a while ago; the third one is drafted since.
    for (const j of db.select().from(jobs).all()) db.update(jobs).set({ fit: { ...j.fit!, skills: 40, at: "2026-01-01T00:00:00.000Z" } }).where(eq(jobs.id, j.id)).run();
    const [, , drafted] = db.select().from(jobs).all();
    db.update(jobs).set({ stage: "drafted" }).where(eq(jobs.id, drafted.id)).run();

    const again = new Date().toISOString();
    const claude = fakeClaude((n) => ({ ...score(n), skills: 90 }));
    queueRun(db, "fit", { again });
    await tick(db, { fit: fitHandler(claude) });
    expect(claude).toHaveBeenCalledOnce();
    expect(claude.mock.calls[0][1]).toMatch(/^Score these 2 jobs\./);
    expect(db.select().from(jobs).all().map((j) => [j.stage, j.fit?.skills])).toEqual([["scored", 90], ["scored", 90], ["drafted", 40]]);

    // The same request carried on after a cut (a stop, the daily cap): nothing older is left, so no Claude.
    const resumed = fakeClaude(score);
    queueRun(db, "fit", { again });
    await tick(db, { fit: fitHandler(resumed) });
    expect(resumed).not.toHaveBeenCalled();
    expect(db.select().from(runs).all().at(-1)?.summary).toBe("No jobs to score");
  });

  it("opens the job when only one scored high", async () => {
    setSetting(db, "draftsPerDay", 0);
    addCheckedJobs(1);
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(fakeClaude(score)) });
    const [job] = db.select().from(jobs).all();
    expect(db.select().from(notifications).all()).toMatchObject([{ title: "1 job scored 70 or more", body: "Junior Backend Engineer 1 at Acme (70)", href: `/jobs/${job.id}` }]);
  });

  it("drops a job when Claude names a deal-breaker, and leaves a job it skipped for the next run", async () => {
    addCheckedJobs(3);
    setSetting(db, "draftsPerDay", 0); // no draft run in the queue between the two fit runs
    const claude = fakeClaude((n) => (n === 2 ? { ...score(n), dealBreaker: "On-site in Texas, no sponsorship" } : n === 3 ? null : score(n)));
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(claude) });

    expect(db.select().from(runs).get()!.summary).toBe("1 scored, 1 dropped for a deal-breaker. 1 missing from Claude's answer, left for the next fit run");
    const [first, second, third] = db.select().from(jobs).all();
    expect(first.stage).toBe("scored");
    expect(second).toMatchObject({ stage: "dropped", dropReason: "On-site in Texas, no sponsorship", droppedBy: "fit" });
    expect(third.stage).toBe("checked");

    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(fakeClaude(score)) });
    expect(db.select().from(jobs).where(eq(jobs.id, third.id)).get()!.stage).toBe("scored");
  });

  it("is queued by a check run that passed jobs", async () => {
    const { checkHandler } = await import("./check");
    saveFound(db, toFoundJob(freehireJob()), null);
    queueRun(db, "check");
    await tick(db, { check: checkHandler() });
    expect(takeNextRun(db)?.kind).toBe("fit");
  });

  it("isn't queued by a check run while the automatic fit check is off: the summary says to press Score", async () => {
    const { checkHandler } = await import("./check");
    setSetting(db, "autoTasks", { fit: false });
    saveFound(db, toFoundJob(freehireJob()), null);
    queueRun(db, "check");
    await tick(db, { check: checkHandler() });
    expect(takeNextRun(db)).toBeNull();
    expect(db.select().from(runs).get()!.summary).toMatch(/automatic fit check is off: press Score/);
  });
});
