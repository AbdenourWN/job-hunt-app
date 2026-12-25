/**
 * The runs table's rules, shared by both programs: the web app queues runs and asks them to
 * stop; the worker takes them, reports progress and finishes them.
 */
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { AppDb } from "./client";
import { runs, type RunProgress } from "./schema";

export type Run = typeof runs.$inferSelect;

const now = () => new Date().toISOString();

/** Asks the worker for some work. Returns the new run's id at once; the worker picks it up within 2 s. */
export function queueRun(db: AppDb, kind: string, params: Record<string, unknown> = {}): number {
  return db.insert(runs).values({ kind, params }).returning({ id: runs.id }).get().id;
}

/** Queues a run of this kind unless one is already queued or running (that one will see the new work too). */
export function queueOnce(db: AppDb, kind: string): number | null {
  const waiting = db.select({ id: runs.id }).from(runs).where(and(eq(runs.kind, kind), inArray(runs.status, ["queued", "running"]))).get();
  return waiting ? null : queueRun(db, kind);
}

/**
 * Takes the oldest queued run that isn't waiting and marks it running, in one statement so a run
 * is never taken twice.
 */
export function takeNextRun(db: AppDb, at = new Date()): Run | null {
  const time = at.toISOString();
  return (
    db
      .update(runs)
      .set({ status: "running", startedAt: time, waitUntil: null })
      .where(
        eq(
          runs.id,
          sql`(select id from ${runs} where ${runs.status} = 'queued' and (${runs.waitUntil} is null or ${runs.waitUntil} <= ${time}) order by ${runs.id} limit 1)`,
        ),
      )
      .returning()
      .get() ?? null
  );
}

/**
 * Puts a running run back in the queue until `until` (your Claude limit, the daily cap); the reason
 * shows as its progress. It then carries on with what is left. At least a minute, so a reset time
 * already past can't make the worker ask Claude again and again.
 */
export function waitRun(db: AppDb, id: number, until: Date, reason: string) {
  const at = new Date(Math.max(until.getTime(), Date.now() + 60_000));
  const last = db.select({ progress: runs.progress }).from(runs).where(eq(runs.id, id)).get()?.progress;
  db.update(runs)
    .set({ status: "queued", startedAt: null, waitUntil: at.toISOString(), progress: { done: last?.done ?? 0, total: last?.total ?? null, label: reason } })
    .where(eq(runs.id, id))
    .run();
}

/** Adds to a run's params what it found along the way (the job it added, the draft it queued), so a run that waits carries on from there. */
export function mergeParams(db: AppDb, id: number, extra: Record<string, unknown>) {
  const params = db.select({ params: runs.params }).from(runs).where(eq(runs.id, id)).get()?.params ?? {};
  db.update(runs)
    .set({ params: { ...params, ...extra } })
    .where(eq(runs.id, id))
    .run();
}

/** One run. */
export function getRun(db: AppDb, id: number): Run | undefined {
  return db.select().from(runs).where(eq(runs.id, id)).get();
}

/** The newest draft run you asked for this job (its params.jobIds name it). */
export function draftRunFor(db: AppDb, jobId: number): Run | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "draft"), sql`exists (select 1 from json_each(${runs.params}, '$.jobIds') where value = ${jobId})`))
    .orderBy(desc(runs.id))
    .limit(1)
    .get();
}

/** A fill of this draft's form that is queued or running. */
export function activeFill(db: AppDb, draftId: number): Run | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "fill"), inArray(runs.status, ["queued", "running"]), sql`json_extract(${runs.params}, '$.draftId') = ${draftId}`))
    .get();
}

/** Suggestions being made for this draft, or fixes being applied to it. */
export function activeFix(db: AppDb, draftId: number): Run | undefined {
  return db
    .select()
    .from(runs)
    .where(and(inArray(runs.kind, ["fix", "revise"]), inArray(runs.status, ["queued", "running"]), sql`json_extract(${runs.params}, '$.draftId') = ${draftId}`))
    .get();
}

/** A run of this kind for this job (its params.jobId) that is queued or running. */
export function activeForJob(db: AppDb, kind: string, jobId: number): Run | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, kind), inArray(runs.status, ["queued", "running"]), sql`json_extract(${runs.params}, '$.jobId') = ${jobId}`))
    .get();
}

/** A contact search for this application that is queued or running. */
export function activeContact(db: AppDb, jobId: number): Run | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "contact"), inArray(runs.status, ["queued", "running"]), sql`json_extract(${runs.params}, '$.jobId') = ${jobId}`))
    .get();
}

/** A run of this kind that is queued or running. */
export function activeRun(db: AppDb, kind: string): Run | undefined {
  return db.select().from(runs).where(and(eq(runs.kind, kind), inArray(runs.status, ["queued", "running"]))).get();
}

/** True while any run is queued or running. */
export const anyRunActive = (db: AppDb) => !!db.select({ id: runs.id }).from(runs).where(inArray(runs.status, ["queued", "running"])).limit(1).get();

/** Every fill that is queued or running, by its draft. */
export function activeFills(db: AppDb): Map<number, Run> {
  const rows = db.select().from(runs).where(and(eq(runs.kind, "fill"), inArray(runs.status, ["queued", "running"]))).all();
  return new Map(rows.map((r) => [Number((r.params as { draftId?: number }).draftId), r]));
}

/** The newest runs of a kind, newest first: one page of them. */
export function recentRuns(db: AppDb, kind: string, limit = 10, offset = 0): Run[] {
  return db.select().from(runs).where(eq(runs.kind, kind)).orderBy(desc(runs.id)).limit(limit).offset(offset).all();
}

/** How many runs of a kind there are. */
export const countOfKind = (db: AppDb, kind: string) => db.select({ n: sql<number>`count(*)` }).from(runs).where(eq(runs.kind, kind)).get()!.n;

export function setProgress(db: AppDb, id: number, progress: RunProgress) {
  db.update(runs).set({ progress }).where(eq(runs.id, id)).run();
}

/** Ends a run: the text is its summary, or its error when it failed. */
export function finishRun(db: AppDb, id: number, status: "done" | "failed" | "stopped", text: string) {
  db.update(runs)
    .set({ status, finishedAt: now(), ...(status === "failed" ? { error: text } : { summary: text }) })
    .where(eq(runs.id, id))
    .run();
}

/** The Stop button. A queued run stops at once; a running one stops after the item it is on. False when it already ended. */
export function requestStop(db: AppDb, id: number): boolean {
  const waiting = db
    .update(runs)
    .set({ status: "stopped", finishedAt: now(), summary: "Stopped before it started" })
    .where(and(eq(runs.id, id), eq(runs.status, "queued")))
    .run();
  if (waiting.changes) return true;
  return db.update(runs).set({ stopRequested: true }).where(and(eq(runs.id, id), eq(runs.status, "running"))).run().changes > 0;
}

/** True once Stop was pressed for this run (or the run is gone). */
export function stopWanted(db: AppDb, id: number): boolean {
  return db.select({ stop: runs.stopRequested }).from(runs).where(eq(runs.id, id)).get()?.stop ?? true;
}

/** The newest run of a kind, whatever its status. */
export function latestRun(db: AppDb, kind: string): Run | null {
  return db.select().from(runs).where(eq(runs.kind, kind)).orderBy(desc(runs.id)).limit(1).get() ?? null;
}

/** The newest run of a kind that ended, for "last collect 2 h ago". */
export function lastEnded(db: AppDb, kind: string): Run | null {
  return db.select().from(runs).where(and(eq(runs.kind, kind), inArray(runs.status, ["done", "failed", "stopped"]))).orderBy(desc(runs.id)).limit(1).get() ?? null;
}

/**
 * What the screens' live strip shows: runs queued or running, oldest first, then runs that ended in
 * the last `recentMs`, newest first.
 */
export function liveRuns(db: AppDb, recentMs = 20_000, at = new Date()): Run[] {
  const since = new Date(at.getTime() - recentMs).toISOString();
  const active = db.select().from(runs).where(inArray(runs.status, ["queued", "running"])).orderBy(asc(runs.id)).all();
  const ended = db.select().from(runs).where(gte(runs.finishedAt, since)).orderBy(desc(runs.finishedAt)).limit(3).all();
  return [...active, ...ended];
}

/**
 * When the worker starts: a run it left running goes back in the queue, where its old id puts it
 * first in line. It carries on where it was, because the jobs it already finished have moved on
 * to their next stage. One whose Stop was pressed ends as stopped instead. Returns how many went back.
 */
export function resumeInterrupted(db: AppDb): number {
  db.update(runs)
    .set({ status: "stopped", finishedAt: now(), summary: "Stopped" })
    .where(and(eq(runs.status, "running"), eq(runs.stopRequested, true)))
    .run();
  return db.update(runs).set({ status: "queued", startedAt: null }).where(eq(runs.status, "running")).run().changes;
}
