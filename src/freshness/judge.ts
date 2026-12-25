/**
 * Judges whether a job is still open, in two layers. Proof first: the source says the posting closed or is gone,
 * or the deadline the posting states has passed; the job is dropped as "Closed". Otherwise the open-odds model
 * (./model.ts) gives the chance it is still open from its age and, when freehire looked at it again after the app
 * found it, how long ago freehire last saw it live, and whether it was reposted. A job whose odds fall under
 * DROP_UNDER is dropped as "Probably expired". freehire's other signals (a refreshed date, ghost-job criteria) are
 * shown with it: too rare in this app's jobs to weigh yet.
 */
import type { Job } from "@/db/jobs";
import type { CheckResult, Freshness } from "@/db/schema";
import type { FreehireStatus } from "@/sources/freehire";
import type { LinkedInPosting } from "@/sources/linkedin";
import { postingDeadline } from "./deadline";
import { openOdds, type Signals } from "./model";

/** Open odds under this drop the job, as "Probably expired". */
export const DROP_UNDER = 15;
/** A LinkedIn page that still takes applications: LinkedIn marks closed ones itself. */
export const LINKEDIN_LIVE_ODDS = 95;

/** What was read about the job: freehire's record, LinkedIn's page, or nothing beyond the posting. */
export type Reading = { read: "freehire"; status: FreehireStatus | null } | { read: "linkedin"; posting: LinkedInPosting | null } | { read: "posting" };

const DAY = 86_400_000;
const day = (iso: string) => iso.slice(0, 10);
const daysSince = (iso: string, now: Date) => Math.max(0, (now.getTime() - new Date(iso).getTime()) / DAY);

export interface Judgement {
  freshness: Freshness;
  /** The check result that drops the job, or null. */
  drop: CheckResult | null;
}

export function judge(job: Pick<Job, "postedAt" | "firstSeenAt" | "description">, reading: Reading, now = new Date()): Judgement {
  const posted = job.postedAt ?? job.firstSeenAt;
  const ageDays = daysSince(posted, now);
  const signals: string[] = [`Posted ${Math.round(ageDays)} days ago`];
  const closed = (proof: string): Judgement => ({
    freshness: { odds: 0, proof, signals: [proof, ...signals], read: reading.read, at: now.toISOString() },
    drop: { rule: "closed", effect: "drop", label: "Closed", evidence: proof },
  });

  const deadline = postingDeadline(job.description, new Date(posted));
  if (deadline && deadline.at < now) return closed(`The posting's deadline (${day(deadline.at.toISOString())}) has passed: "${deadline.evidence}"`);
  if (deadline) signals.push(`Deadline ${day(deadline.at.toISOString())}`);

  const model: Signals = { ageDays };
  if (reading.read === "freehire") {
    const s = reading.status;
    if (!s) return closed("freehire no longer knows this posting");
    if (s.closedAt) return closed(`freehire saw it close on ${day(s.closedAt)}`);
    // Only a sighting after the app found it shows freehire looks at it again; some sources it reads once.
    if (s.lastSeenAt && s.lastSeenAt > job.firstSeenAt) {
      model.unseenDays = daysSince(s.lastSeenAt, now);
      signals.push(model.unseenDays < 1 ? "freehire confirmed it live today" : `freehire last confirmed it live ${Math.round(model.unseenDays)} days ago`);
    } else signals.push("freehire hasn't looked at it again since the app found it");
    model.reposts = s.reposts;
    if (s.reality === "likely-evergreen") signals.push("freehire: likely an always-open posting");
    if (s.fakeFreshness) signals.push("freehire: its posting date looks refreshed");
    if (s.reposts > 1) signals.push(`Reposted ${s.reposts} times`);
    if (s.ghost.length) signals.push(`freehire ghost-job signals: ${s.ghost.join(", ")}`);
  } else if (reading.read === "linkedin") {
    if (!reading.posting) return closed("LinkedIn says this job no longer exists");
    if (reading.posting.closed) return closed("LinkedIn: No longer accepting applications");
    signals.push("LinkedIn still takes applications");
    return { freshness: { odds: LINKEDIN_LIVE_ODDS, proof: null, signals, read: "linkedin", at: now.toISOString() }, drop: null };
  }

  const odds = openOdds(model);
  const freshness: Freshness = { odds, proof: null, signals, read: reading.read, at: now.toISOString() };
  return {
    freshness,
    drop: odds < DROP_UNDER ? { rule: "expired", effect: "drop", label: "Probably expired", evidence: `${odds}% chance it is still open: ${signals.join("; ")}` } : null,
  };
}
