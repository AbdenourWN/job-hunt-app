/**
 * What the freshness check reads and writes: which jobs are due a look, and saving what it found. A job it finds
 * closed, or very likely expired, is dropped like the free checks drop one (with the reason and the words that
 * did it, first in its checks), unless you kept, restored, added or sent it: those only get the finding.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { AppDb } from "./client";
import type { Job } from "./jobs";
import { isFreehireLink } from "@/sources/freehire";
import { jobs, type CheckResult, type Freshness } from "./schema";

/** How long one look holds, in hours, per source: freehire costs nothing; LinkedIn is asked sparingly. */
export const LOOK_EVERY_HOURS = { freehire: 20, linkedin: 72, posting: 20 } as const;
/** A job gets an automatic draft only when its open odds are at least this (or it wasn't looked at yet). */
export const DRAFT_MIN_ODDS = 50;
/** LinkedIn jobs are looked at only when they are worth a request: drafted, or scored at least this. */
export const LINKEDIN_MIN_SCORE = 50;

/** How a job's status is read: freehire's record, LinkedIn's page, or only the posting (its age and text). */
export function readBy(job: Pick<Job, "source">): Freshness["read"] {
  return job.source === "freehire" ? "freehire" : job.source === "linkedin" ? "linkedin" : "posting";
}

/**
 * True when the job's last look is older than its source's interval. A job just found counts as looked at when it
 * was found (the search showed it live), so a freshness run right after a collect doesn't ask about it again.
 */
export function lookDue(job: Pick<Job, "source" | "freshness" | "firstSeenAt">, at: Date): boolean {
  const last = job.freshness?.at ?? job.firstSeenAt;
  return at.getTime() - new Date(last).getTime() >= LOOK_EVERY_HOURS[readBy(job)] * 3_600_000;
}

/**
 * The jobs in play that are due a look: not dropped and not sent (an application has its own tracking). A LinkedIn
 * job only when drafted or scored LINKEDIN_MIN_SCORE or more: the others are judged on their posting alone.
 */
export function jobsDueALook(db: AppDb, at = new Date()): Job[] {
  return db
    .select()
    .from(jobs)
    .where(and(inArray(jobs.stage, ["new", "checked", "scored", "drafted"]), isNull(jobs.sentAt)))
    .all()
    .filter((j) => lookDue(j, at));
}

/** True when a LinkedIn job is worth asking LinkedIn about. */
export function worthALinkedInLook(job: Pick<Job, "stage" | "fit">): boolean {
  return job.stage === "drafted" || (job.fit?.score ?? 0) >= LINKEDIN_MIN_SCORE;
}

/**
 * Saves a look, and the posting's newer link when freehire gives one for a job whose link was freehire's. With `drop` the job is dropped by the checks, the reason first in its checks so Dropped shows the
 * words that did it, unless you kept or sent it. Returns true when it was dropped.
 */
export function saveFreshness(db: AppDb, id: number, freshness: Freshness, drop: CheckResult | null, link?: string): boolean {
  const job = db.select({ kept: jobs.keptByYou, sentAt: jobs.sentAt, checks: jobs.checks, stage: jobs.stage, url: jobs.url }).from(jobs).where(eq(jobs.id, id)).get();
  if (!job) return false;
  // freehire's link for it changed (it gives the posting's own link, or no longer its redirect): take the new one.
  if (link && link !== job.url && isFreehireLink(job.url)) db.update(jobs).set({ url: link }).where(eq(jobs.id, id)).run();
  const dropping = !!drop && !job.kept && !job.sentAt && job.stage !== "dropped";
  db.update(jobs)
    .set(
      dropping
        ? { freshness, stage: "dropped", droppedBy: "check", dropReason: drop.label, checks: [drop, ...job.checks.filter((c) => c.rule !== drop.rule)] }
        : { freshness },
    )
    .where(eq(jobs.id, id))
    .run();
  return dropping;
}
