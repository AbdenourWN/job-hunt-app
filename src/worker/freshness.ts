/**
 * The "freshness" run: looks again at the jobs in play to find the ones that closed or very likely expired, and
 * drops them (src/freshness/judge.ts). freehire's jobs are asked of freehire's public API, free; LinkedIn's only when
 * LinkedIn is on and they are worth a request (drafted, or a good score), at the collect's pace, stopping at the first sign LinkedIn
 * wants it to; the rest are judged on their posting. Jobs you kept or sent are looked at but never dropped.
 * Nothing here asks Claude.
 */
import type { AppDb } from "@/db/client";
import { jobsDueALook, readBy, saveFreshness, worthALinkedInLook } from "@/db/freshness";
import type { Job } from "@/db/jobs";
import type { Freshness } from "@/db/schema";
import { getSetting } from "@/db/settings";
import { linkedInStopped } from "@/db/notifications";
import { judge, type Reading } from "@/freshness/judge";
import { plural } from "@/lib/format";
import { Pacer } from "@/lib/pacer";
import { freehireStatus } from "@/sources/freehire";
import { fetchLinkedInPosting, LinkedInBlocked } from "@/sources/linkedin";
import { sourceDefaults, type SourceDeps } from "./collect";
import type { Handler } from "./loop";

export interface FreshnessDeps extends SourceDeps {
  /** Spaces out freehire's requests: about two a second, far under its limit. */
  freehireStatusPacer: Pacer;
}

export const freshnessDefaults: FreshnessDeps = { ...sourceDefaults, freehireStatusPacer: new Pacer(500) };

export function freshnessHandler(deps: FreshnessDeps = freshnessDefaults): Handler {
  return async ({ db, progress, stopWanted }) => {
    const now = new Date();
    const due = jobsDueALook(db, now);
    if (!due.length) return "No jobs due a look";
    let closed = 0;
    let expired = 0;
    let looked = 0;
    let skipped = 0;
    let blocked: string | null = null;
    const linkedInOn = getSetting(db, "linkedInOn");
    const failed: string[] = [];

    for (const [i, job] of due.entries()) {
      if (stopWanted()) break;
      progress(i, due.length, "Looking at whether jobs are still open");
      let reading: Reading;
      const by = readBy(job);
      try {
        if (by === "freehire") {
          await deps.freehireStatusPacer.wait();
          reading = { read: "freehire", status: await freehireStatus(job.sourceId, deps.fetcher) };
        } else if (by === "linkedin" && linkedInOn && worthALinkedInLook(job)) {
          if (blocked) {
            skipped++;
            continue;
          }
          await deps.linkedInPacer.wait();
          reading = { read: "linkedin", posting: await fetchLinkedInPosting(job.sourceId, deps.fetcher, deps.linkedInWaits) };
        } else reading = { read: "posting" };
      } catch (err) {
        if (err instanceof LinkedInBlocked) blocked = err.message;
        else if (failed.length < 3) failed.push(`${job.title} at ${job.company}: ${(err as Error).message}`);
        skipped++;
        continue;
      }

      const { freshness, drop } = judge(job, reading, now);
      looked++;
      if (saveFreshness(db, job.id, freshness, drop, reading.read === "freehire" ? reading.status?.link : undefined)) {
        if (drop?.rule === "closed") closed++;
        else expired++;
      }
    }
    progress(due.length, due.length, "Done");
    if (blocked) linkedInStopped(db, `${plural(skipped, "LinkedIn job")} wait for the next freshness check.`);

    const parts = [`${plural(looked, "job")} looked at: ${closed} closed, ${expired} probably expired, dropped`];
    if (skipped) parts.push(`${skipped} left for the next look${blocked ? ` (${blocked})` : ""}`);
    if (failed.length) parts.push(`Couldn't read: ${failed.join("; ")}`);
    return parts.join(". ");
  };
}

/**
 * A free look just before an automatic draft: freehire's record for a freehire job, the posting's deadline for any
 * other. LinkedIn isn't asked here: the daily freshness run does that. Saved like any look (a closed job is dropped);
 * the last look stands when freehire can't be read now.
 */
export async function lookBeforeDraft(db: AppDb, job: Job, fetcher: typeof fetch = fetch): Promise<Freshness | null> {
  let reading: Reading = { read: "posting" };
  if (job.source === "linkedin") return job.freshness;
  if (job.source === "freehire") {
    try {
      reading = { read: "freehire", status: await freehireStatus(job.sourceId, fetcher) };
    } catch {
      return job.freshness;
    }
  }
  const { freshness, drop } = judge(job, reading);
  saveFreshness(db, job.id, freshness, drop, reading.read === "freehire" ? reading.status?.link : undefined);
  return freshness;
}
