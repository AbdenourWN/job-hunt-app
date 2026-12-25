/** The fills table's rules: each page the app filled, with its field report. */
import { asc, desc, eq, inArray } from "drizzle-orm";
import { isLinkedIn } from "@/lib/text";
import type { AppDb } from "./client";
import { getDraft } from "./drafts";
import { getJob } from "./jobs";
import { activeFill, queueRun } from "./runs";
import { fills } from "./schema";

export type Fill = typeof fills.$inferSelect;

export function saveFill(db: AppDb, fill: typeof fills.$inferInsert): number {
  return db.insert(fills).values(fill).returning({ id: fills.id }).get().id;
}

/** A job's latest filled page. */
export function latestFill(db: AppDb, jobId: number): Fill | undefined {
  return db.select().from(fills).where(eq(fills.jobId, jobId)).orderBy(desc(fills.id)).get();
}

/** The latest filled page of each of these jobs, by job. */
export function latestFills(db: AppDb, jobIds: number[]): Map<number, Fill> {
  if (!jobIds.length) return new Map();
  const rows = db.select().from(fills).where(inArray(fills.jobId, jobIds)).orderBy(asc(fills.id)).all();
  return new Map(rows.map((f) => [f.jobId, f]));
}

/**
 * Open and fill several drafts' forms: one fill run each, which the worker does one after another, each in a
 * tab of its own. Left out: LinkedIn jobs (Easy Apply is yours), drafts already waiting or being filled, and
 * drafts whose job was dropped or is gone.
 */
export function queueFills(db: AppDb, draftIds: number[]): { queued: number; linkedIn: number; busy: number } {
  const counts = { queued: 0, linkedIn: 0, busy: 0 };
  for (const id of new Set(draftIds)) {
    const draft = getDraft(db, id);
    const job = draft && getJob(db, draft.jobId);
    if (!job || job.stage === "dropped") continue;
    if (isLinkedIn(job.url)) counts.linkedIn++;
    else if (activeFill(db, id)) counts.busy++;
    else {
      queueRun(db, "fill", { draftId: id, open: true });
      counts.queued++;
    }
  }
  return counts;
}
