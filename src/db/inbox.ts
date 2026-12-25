/**
 * What the Inbox and the menu read: the jobs still in play, in groups, and how many are at each step.
 * Only the web app uses these.
 */
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { AppDb } from "./client";
import type { Job } from "./jobs";
import { applicationSteps, jobs, runs, type WorkMode } from "./schema";

/** The Inbox's filters, from the page's address (?q=&country=&mode=&min=&source=&found=last). */
export interface InboxFilters {
  /** Words in the title or the company. */
  q?: string;
  /** A two-letter country code. */
  country?: string;
  mode?: WorkMode;
  /** The lowest fit score shown; jobs not scored yet are hidden when it is set. */
  min?: number;
  /** Only the jobs the last collect found first. */
  fresh?: boolean;
  /** Where it was found first: "freehire", "linkedin", "web". */
  source?: string;
}

const COLUMNS = {
  id: jobs.id,
  title: jobs.title,
  company: jobs.company,
  location: jobs.location,
  countries: jobs.countries,
  workMode: jobs.workMode,
  postedAt: jobs.postedAt,
  source: jobs.source,
  url: jobs.url,
  stage: jobs.stage,
  checks: jobs.checks,
  fit: jobs.fit,
  freshness: jobs.freshness,
  firstSeenAt: jobs.firstSeenAt,
  foundByRun: jobs.foundByRun,
};

/** A job as a list shows it: no posting text. */
export type JobRow = Pick<Job, keyof typeof COLUMNS>;

export interface Inbox {
  /** Scored at or above the draft score, best first (the score times the chance it is still open): the jobs to look at. */
  best: JobRow[];
  /** Scored below it, best first. */
  below: JobRow[];
  /** Not scored yet (waiting for the free checks or the fit check), newest first. */
  waiting: JobRow[];
  /** Every country the jobs in play name, for the country filter. */
  countries: string[];
  /** Every source of the jobs in play, for the source filter. */
  sources: string[];
}

const newest = (a: JobRow, b: JobRow) => (b.postedAt ?? b.firstSeenAt).localeCompare(a.postedAt ?? a.firstSeenAt);
/** The score times the chance the job is still open (100 before the freshness check's first look). */
const worth = (j: JobRow) => (j.fit?.score ?? 0) * (j.freshness?.odds ?? 100);
const best = (a: JobRow, b: JobRow) => worth(b) - worth(a) || newest(a, b);

/** The newest collect that ran (or runs now): the one "In the last collect" means. */
export function lastCollectId(db: AppDb): number | null {
  return db.select({ id: runs.id }).from(runs).where(and(eq(runs.kind, "collect"), ne(runs.status, "queued"))).orderBy(desc(runs.id)).limit(1).get()?.id ?? null;
}

/** The jobs not yet drafted, dropped or sent, filtered and in their groups. `minScore` is the draft score (draftMinScore). */
export function inboxJobs(db: AppDb, filters: InboxFilters, minScore: number): Inbox {
  const rows: JobRow[] = db.select(COLUMNS).from(jobs).where(and(inArray(jobs.stage, ["new", "checked", "scored"]), isNull(jobs.sentAt))).all();
  const words = (filters.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const lastCollect = filters.fresh ? lastCollectId(db) : null;
  const shown = rows.filter((job) => {
    const text = `${job.title} ${job.company}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) return false;
    if (filters.country && !job.countries.includes(filters.country)) return false;
    if (filters.mode && job.workMode !== filters.mode) return false;
    if (filters.source && job.source !== filters.source) return false;
    if (filters.min !== undefined && (job.fit?.score ?? -1) < filters.min) return false;
    if (filters.fresh && (lastCollect === null || job.foundByRun !== lastCollect)) return false;
    return true;
  });
  const scored = shown.filter((j) => j.stage === "scored").sort(best);
  return {
    best: scored.filter((j) => j.fit!.score >= minScore),
    below: scored.filter((j) => j.fit!.score < minScore),
    waiting: shown.filter((j) => j.stage !== "scored").sort(newest),
    countries: [...new Set(rows.flatMap((j) => j.countries))].sort(),
    sources: [...new Set(rows.map((j) => j.source))].sort(),
  };
}

export interface Counts {
  /** Scored at or above the draft score. */
  best: number;
  below: number;
  /** New or checked: not scored yet. */
  waiting: number;
  /** Drafted and not sent yet: waiting in Review. */
  drafted: number;
  dropped: number;
  /** Sent and not rejected: the applications still going. */
  applications: number;
}

/** How many jobs are at each step, for the tiles and the menu. */
export function jobCounts(db: AppDb, minScore: number): Counts {
  const row = db
    .select({
      best: sql<number>`sum(${jobs.stage} = 'scored' and ${jobs.sentAt} is null and json_extract(${jobs.fit}, '$.score') >= ${minScore})`,
      below: sql<number>`sum(${jobs.stage} = 'scored' and ${jobs.sentAt} is null and json_extract(${jobs.fit}, '$.score') < ${minScore})`,
      waiting: sql<number>`sum(${jobs.stage} in ('new', 'checked') and ${jobs.sentAt} is null)`,
      drafted: sql<number>`sum(${jobs.stage} = 'drafted' and ${jobs.sentAt} is null)`,
      dropped: sql<number>`sum(${jobs.stage} = 'dropped')`,
      // The stage of an application is its newest move; one with none is still "sent". The names are written out:
      // in a one-table query Drizzle leaves the table off a column, and "id" would then be the step's own.
      applications: sql<number>`sum(${jobs.sentAt} is not null and coalesce((select s.stage from ${applicationSteps} s where s.job_id = jobs.id and s.stage is not null order by s.id desc limit 1), 'sent') != 'rejected')`,
    })
    .from(jobs)
    .get();
  return { best: row?.best ?? 0, below: row?.below ?? 0, waiting: row?.waiting ?? 0, drafted: row?.drafted ?? 0, dropped: row?.dropped ?? 0, applications: row?.applications ?? 0 };
}
