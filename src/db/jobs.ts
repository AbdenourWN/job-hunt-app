import { and, asc, eq, inArray, isNull, like, ne, sql } from "drizzle-orm";
import { EUROPE, placeOf, type Places } from "@/lib/places";
import { skippedSite } from "@/lib/sites";
import { jobKey } from "@/lib/text";
import { sameJobTitle } from "@/lib/titles";
import type { FoundJob } from "@/sources/types";
import type { AppDb } from "./client";
import { deletedJobs, drafts, jobs, type CheckResult, type FitResult, type JobDetails, type JobStage } from "./schema";

export type Job = typeof jobs.$inferSelect;

const now = () => new Date().toISOString();

/** Which of a posting's countries names it. Fixed, whatever your own places are: a job keeps its key when your lists change. */
const KEY_PLACES: Places = { countries: new Set([...EUROPE, "qa", "ae"]), cities: new Map([["ca", ["vancouver"]]]), remote: true };

/** The country a job's key uses: the first of those it names, else the first it names. */
function keyCountry(found: FoundJob): string | null {
  const inPlaces = found.countries.find((c) => placeOf({ ...found, countries: [c] }, KEY_PLACES) === "in");
  return inPlaces ?? found.countries[0] ?? null;
}

/** A job already known that is this one: the same key, or the same company and country with a reworded title. */
function knownAs(db: AppDb, found: FoundJob, key: string): Job | undefined {
  const exact = db.select().from(jobs).where(eq(jobs.key, key)).get();
  if (exact) return exact;
  const [company, , country] = key.split("|");
  return db
    .select()
    .from(jobs)
    .where(and(like(jobs.key, `${company}|%|${country}`), sql`coalesce(${jobs.droppedBy}, '') != 'duplicate'`))
    .orderBy(asc(jobs.id))
    .all()
    .find((j) => sameJobTitle(j.title, found.title));
}

/** True when you deleted this posting from Dropped: the same key, or the same company and country with a reworded title. */
function wasDeleted(db: AppDb, title: string, key: string): boolean {
  const [company, , country] = key.split("|");
  return db
    .select({ key: deletedJobs.key, title: deletedJobs.title })
    .from(deletedJobs)
    .where(like(deletedJobs.key, `${company}|%|${country}`))
    .all()
    .some((d) => d.key === key || sameJobTitle(d.title, title));
}

/**
 * Saves a job a source found, or recognises one already known (the same key, or the same company and
 * country under a reworded title): then it only notes the date and where else it was seen, and takes
 * the posting text if the known one has none yet. A posting you deleted stays out. True when the job is new.
 */
export function saveFound(db: AppDb, found: FoundJob, runId: number | null): boolean {
  const key = jobKey(found.company, found.title, keyCountry(found));
  const known = knownAs(db, found, key);
  if (!known) {
    if (wasDeleted(db, found.title, key)) return false;
    db.insert(jobs).values({ ...found, key, foundByRun: runId }).run();
    return true;
  }

  const alsoAt = known.url === found.url || known.alsoAt.some((a) => a.url === found.url) ? known.alsoAt : [...known.alsoAt, { source: found.source, url: found.url }];
  const takeText = !known.description && found.description;
  db.update(jobs)
    .set({
      lastSeenAt: now(),
      alsoAt,
      ...(takeText ? { description: found.description, details: { ...found.details, ...known.details } } : {}),
    })
    .where(eq(jobs.id, known.id))
    .run();
  return false;
}

export function getJob(db: AppDb, id: number): Job | undefined {
  return db.select().from(jobs).where(eq(jobs.id, id)).get();
}

/** A job already saved under this link, as its first link or one of the others. */
export function jobByUrl(db: AppDb, url: string): Job | undefined {
  return (
    db.select().from(jobs).where(eq(jobs.url, url)).get() ??
    db
      .select()
      .from(jobs)
      .where(sql`exists (select 1 from json_each(${jobs.alsoAt}) where json_extract(value, '$.url') = ${url})`)
      .get()
  );
}

/**
 * A job you added from a link: saved as new, or recognised as one already known (the same link, or the
 * same company, title and country), which a drop then doesn't keep away: it is restored. Either way it is
 * kept by you from now on. Returns its id and whether it was new.
 */
export function addByYou(db: AppDb, found: FoundJob, runId: number | null): { id: number; isNew: boolean } {
  const known = jobByUrl(db, found.url) ?? knownAs(db, found, jobKey(found.company, found.title, keyCountry(found)));
  if (!known) {
    const key = jobKey(found.company, found.title, keyCountry(found));
    const id = db.insert(jobs).values({ ...found, key, foundByRun: runId, keptByYou: true }).returning({ id: jobs.id }).get().id;
    return { id, isNew: true };
  }
  keepJob(db, known.id);
  if (!known.description && found.description) db.update(jobs).set({ description: found.description }).where(eq(jobs.id, known.id)).run();
  return { id: known.id, isNew: false };
}

/** Marks a job you chose as kept, restoring it first when it was dropped. */
export function keepJob(db: AppDb, id: number) {
  restoreJob(db, id);
  db.update(jobs).set({ keptByYou: true, lastSeenAt: now() }).where(eq(jobs.id, id)).run();
}

/** Jobs at a stage, oldest first. */
export function jobsAt(db: AppDb, stage: JobStage): Job[] {
  return db.select().from(jobs).where(eq(jobs.stage, stage)).orderBy(asc(jobs.id)).all();
}

/** True when you restored, added or sent the job: nothing automatic drops it. */
function kept(db: AppDb, id: number): boolean {
  const job = db.select({ kept: jobs.keptByYou, sentAt: jobs.sentAt }).from(jobs).where(eq(jobs.id, id)).get();
  return !!job && (job.kept || job.sentAt !== null);
}

/**
 * Ends a job's free checks: checked, or dropped with the first deal-breaker as the reason. A job you kept
 * is checked whatever they found: its results still say what would have dropped it. Saves any text fetched for it.
 */
export function finishChecks(db: AppDb, id: number, results: CheckResult[], fetched: { description?: string | null; details?: JobDetails; seniority?: string | null } = {}) {
  const drop = kept(db, id) ? undefined : results.find((r) => r.effect === "drop");
  db.update(jobs)
    .set({
      ...Object.fromEntries(Object.entries(fetched).filter(([, v]) => v !== undefined)),
      checks: results,
      stage: drop ? "dropped" : "checked",
      dropReason: drop?.label ?? null,
      droppedBy: drop ? "check" : null,
      checkedAt: now(),
    })
    .where(eq(jobs.id, id))
    .run();
}

/** Saves the fit check's answer: the job is scored, or dropped when Claude found a deal-breaker (a job you kept is scored, the deal-breaker noted). */
export function saveFit(db: AppDb, id: number, fit: FitResult) {
  db.update(jobs)
    .set(fit.dealBreaker && !kept(db, id) ? { fit, stage: "dropped", dropReason: fit.dealBreaker, droppedBy: "fit" } : { fit, stage: "scored" })
    .where(eq(jobs.id, id))
    .run();
}

/**
 * Brings a dropped job back, to where it was: drafted if it has a draft, scored if it has a score,
 * checked if the checks ran, else new. It is then kept: nothing automatic drops it again.
 */
export function restoreJob(db: AppDb, id: number): boolean {
  const job = db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.stage, "dropped"))).get();
  if (!job) return false;
  const drafted = db.select({ id: drafts.id }).from(drafts).where(eq(drafts.jobId, id)).limit(1).get();
  const stage: JobStage = drafted ? "drafted" : job.fit ? "scored" : job.checkedAt ? "checked" : "new";
  db.update(jobs).set({ stage, droppedBy: null, dropReason: null, keptByYou: true }).where(eq(jobs.id, id)).run();
  return true;
}

/** You sent the application yourself, from a draft or without one (or take that back): Applications tracks it from here. */
export function markSent(db: AppDb, id: number, sent: boolean) {
  db.update(jobs).set({ sentAt: sent ? now() : null }).where(eq(jobs.id, id)).run();
}

/**
 * Finds jobs already saved twice under reworded titles (same company and country) and keeps the first
 * one found: the others are dropped as duplicates, with the kept job named as the reason, and their
 * links added to it. Nothing is deleted. Returns the pairs, for you to see.
 */
export function mergeDuplicates(db: AppDb): { kept: Job; dropped: Job }[] {
  const open = db.select().from(jobs).where(ne(jobs.stage, "dropped")).orderBy(asc(jobs.id)).all();
  const groups = new Map<string, Job[]>();
  for (const job of open) {
    const [company, , country] = job.key.split("|");
    groups.set(`${company}|${country}`, [...(groups.get(`${company}|${country}`) ?? []), job]);
  }
  const pairs: { kept: Job; dropped: Job }[] = [];
  for (const group of groups.values()) {
    const keepers: Job[] = [];
    for (const job of group) {
      const keeper = keepers.find((k) => sameJobTitle(k.title, job.title));
      // A job you kept or sent is never dropped as a duplicate.
      if (!keeper || job.keptByYou || job.sentAt) {
        keepers.push(job);
        continue;
      }
      keeper.alsoAt = [...keeper.alsoAt, { source: job.source, url: job.url }, ...job.alsoAt];
      db.update(jobs).set({ alsoAt: keeper.alsoAt }).where(eq(jobs.id, keeper.id)).run();
      db.update(jobs)
        .set({ stage: "dropped", droppedBy: "duplicate", dropReason: `Same job as "${keeper.title}" (#${keeper.id})` })
        .where(eq(jobs.id, job.id))
        .run();
      pairs.push({ kept: keeper, dropped: job });
    }
  }
  return pairs;
}

/** You dropped the job, at any stage, with your reason. Nothing is deleted: the Dropped page can bring it back. False when it was already dropped. */
export function dropByYou(db: AppDb, id: number, reason: string): boolean {
  return (
    db
      .update(jobs)
      .set({ stage: "dropped", droppedBy: "you", dropReason: reason })
      .where(and(eq(jobs.id, id), ne(jobs.stage, "dropped")))
      .run().changes > 0
  );
}

/**
 * Drops the jobs you have from sites you skip, unless you drafted, sent, restored or added them yourself. Dropped,
 * not deleted: Restore brings one back for good. Returns how many it dropped.
 */
export function dropFromSkippedSites(db: AppDb, sites: string[]): number {
  if (!sites.length) return 0;
  const waiting = db
    .select({ id: jobs.id, url: jobs.url, details: jobs.details })
    .from(jobs)
    .where(and(inArray(jobs.stage, ["new", "checked", "scored"]), eq(jobs.keptByYou, false), isNull(jobs.sentAt)))
    .all();
  let dropped = 0;
  for (const job of waiting) {
    const site = skippedSite(job.url, sites, job.details.site);
    if (!site) continue;
    db.update(jobs).set({ stage: "dropped", droppedBy: "check", dropReason: `From ${site}, a site you skip` }).where(eq(jobs.id, job.id)).run();
    dropped++;
  }
  return dropped;
}

/** The jobs in the Inbox that got a score of at least `min` since then, best first: what a fit run found. */
export function scoredSince(db: AppDb, since: string, min: number) {
  return db
    .select({ id: jobs.id, title: jobs.title, company: jobs.company, fit: jobs.fit })
    .from(jobs)
    .where(and(eq(jobs.stage, "scored"), sql`json_extract(${jobs.fit}, '$.score') >= ${min}`, sql`json_extract(${jobs.fit}, '$.at') >= ${since}`))
    .orderBy(sql`json_extract(${jobs.fit}, '$.score') desc`)
    .all();
}

/** How many jobs not sent yet are at each stage: a sent one waits for no check. */
export function stageCounts(db: AppDb): Record<string, number> {
  const rows = db.select({ stage: jobs.stage, n: sql<number>`count(*)` }).from(jobs).where(isNull(jobs.sentAt)).groupBy(jobs.stage).all();
  return Object.fromEntries(rows.map((r) => [r.stage, r.n]));
}
