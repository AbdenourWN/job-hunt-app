/** What the Dropped page reads: every dropped job, why, who dropped it and the words that did. */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { AppDb } from "./client";
import { deletedJobs, drafts, jobs, type DroppedBy } from "./schema";

/** The free checks' rules, as the reason filter names them. */
const RULES: Record<string, string> = {
  "posting-language": "Posting in another language",
  language: "Asks for another language",
  place: "Outside your places",
  sponsorship: "Won't sponsor a visa",
  senior: "Too senior",
  internship: "Internship",
  citizenship: "Citizenship or clearance",
  closed: "Closed",
  expired: "Probably expired",
};

export interface DroppedJob {
  id: number;
  title: string;
  company: string;
  location: string | null;
  countries: string[];
  url: string;
  /** When the app found it. */
  foundAt: string;
  droppedBy: DroppedBy | null;
  reason: string;
  /** The words that triggered it, when a free check dropped it. */
  evidence: string | null;
  /** The reason's group, for the filter: "check:place", "fit", "you:Not interested", "duplicate". */
  why: string;
  score: number | null;
  /** For a duplicate: the job it duplicates. */
  sameAs: number | null;
}

export interface DroppedFilters {
  by?: DroppedBy;
  why?: string;
  q?: string;
  /** A two-letter country code. */
  country?: string;
}

function toDropped(job: typeof jobs.$inferSelect): DroppedJob {
  const drop = job.droppedBy === "check" ? job.checks.find((c) => c.effect === "drop") : undefined;
  const reason = job.dropReason ?? "No reason saved";
  const why =
    job.droppedBy === "check" ? `check:${drop?.rule ?? "other"}` : job.droppedBy === "you" ? `you:${reason.split(":")[0]}` : (job.droppedBy ?? "other");
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    countries: job.countries,
    url: job.url,
    foundAt: job.firstSeenAt,
    droppedBy: job.droppedBy,
    reason,
    evidence: drop?.evidence ?? null,
    why,
    score: job.fit?.score ?? null,
    sameAs: job.droppedBy === "duplicate" ? Number(/#(\d+)\)?$/.exec(reason)?.[1]) || null : null,
  };
}

/** The label a reason group shows in the filter. */
export function whyLabel(why: string): string {
  if (why.startsWith("check:")) return RULES[why.slice(6)] ?? "Another free check";
  if (why.startsWith("you:")) return `You: ${why.slice(4)}`;
  return why === "fit" ? "A deal-breaker the fit check found" : why === "duplicate" ? "Same job as another" : "Other";
}

/** The dropped jobs, newest first, filtered; with how many each dropper and each reason group dropped. */
export function droppedJobs(db: AppDb, filters: DroppedFilters) {
  const all = db.select().from(jobs).where(eq(jobs.stage, "dropped")).orderBy(desc(jobs.id)).all().map(toDropped);
  const by = new Map<string, number>();
  const groups = new Map<string, number>();
  for (const j of all) {
    by.set(j.droppedBy ?? "other", (by.get(j.droppedBy ?? "other") ?? 0) + 1);
    groups.set(j.why, (groups.get(j.why) ?? 0) + 1);
  }
  const words = (filters.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all.filter(
    (j) =>
      (!filters.by || j.droppedBy === filters.by) &&
      (!filters.why || j.why === filters.why) &&
      (!filters.country || j.countries.includes(filters.country)) &&
      words.every((w) => `${j.title} ${j.company}`.toLowerCase().includes(w)),
  );
  return {
    rows,
    /** Every dropped job, whatever the filters show. */
    ids: all.map((j) => j.id),
    by: Object.fromEntries(by) as Partial<Record<DroppedBy | "other", number>>,
    countries: [...new Set(all.flatMap((j) => j.countries))].sort(),
    groups: [...groups].map(([why, n]) => ({ why, label: whyLabel(why), n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
  };
}

/**
 * Deletes these jobs for good, with their drafts, fills and contacts: only ones still dropped and never sent. Their
 * keys stay in deleted_jobs, so a collect doesn't bring them back. Returns how many went, and the draft folders they
 * leave behind for the caller to send to the Recycle Bin.
 */
export function deleteDropped(db: AppDb, ids: number[]): { deleted: number; folders: string[] } {
  if (!ids.length) return { deleted: 0, folders: [] };
  return db.transaction((tx) => {
    const doomed = tx
      .select({ id: jobs.id, key: jobs.key, title: jobs.title })
      .from(jobs)
      .where(and(inArray(jobs.id, ids), eq(jobs.stage, "dropped"), isNull(jobs.sentAt)))
      .all();
    if (!doomed.length) return { deleted: 0, folders: [] };
    const going = doomed.map((j) => j.id);
    const folders = tx.select({ folder: drafts.folder }).from(drafts).where(inArray(drafts.jobId, going)).all().flatMap((d) => (d.folder ? [d.folder] : []));
    // In batches: SQLite takes a limited number of values in one statement.
    for (let i = 0; i < doomed.length; i += 500) {
      tx.insert(deletedJobs).values(doomed.slice(i, i + 500).map(({ key, title }) => ({ key, title }))).onConflictDoNothing().run();
    }
    tx.delete(jobs).where(inArray(jobs.id, going)).run();
    return { deleted: doomed.length, folders };
  });
}
