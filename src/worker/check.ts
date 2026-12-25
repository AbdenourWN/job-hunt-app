/**
 * The "check" run: the free checks on every "new" job. Title and place first (no fetch needed); then the
 * posting text (LinkedIn jobs need their page fetched); then the text checks. Each job ends "checked" or
 * "dropped". A LinkedIn page that can't be fetched now leaves its job "new" for the next check.
 */
import { finishChecks, jobsAt } from "@/db/jobs";
import { queueOnce } from "@/db/runs";
import { activePlaces, autoOn } from "@/db/settings";
import { candidateOf } from "@/candidate/candidate";
import { placeCheck, postingPlaceCheck, textChecks, titleChecks, type CheckInput } from "@/checks/rules";
import type { CheckResult } from "@/db/schema";
import { linkedInStopped } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import { fetchLinkedInPosting, LinkedInBlocked } from "@/sources/linkedin";
import { sourceDefaults, type SourceDeps } from "./collect";
import type { Handler } from "./loop";

export function checkHandler(deps: SourceDeps = sourceDefaults): Handler {
  return async ({ db, progress, stopWanted }) => {
    const pending = jobsAt(db, "new");
    const places = activePlaces(db);
    const candidate = candidateOf(db);
    let passed = 0;
    let dropped = 0;
    let waiting = 0;
    const reasons = new Map<string, number>();
    let blocked: string | null = null;
    const linkedInOn = getSetting(db, "linkedInOn");

    const finish = (id: number, results: CheckResult[], fetched?: Parameters<typeof finishChecks>[3]) => {
      finishChecks(db, id, results, fetched);
      const drop = results.find((r) => r.effect === "drop");
      if (drop) {
        dropped++;
        reasons.set(drop.label, (reasons.get(drop.label) ?? 0) + 1);
      } else passed++;
    };

    for (const [i, job] of pending.entries()) {
      if (stopWanted()) break;
      progress(i, pending.length, "Checking jobs");

      const early = [...titleChecks(job, candidate), placeCheck(job, places)].filter((r): r is CheckResult => r !== null);
      if (early.some((r) => r.effect === "drop")) {
        finish(job.id, early);
        continue;
      }

      const input: CheckInput = { ...job };
      let fetched: Parameters<typeof finishChecks>[3] = {};
      if (!job.description && job.source === "linkedin") {
        if (blocked || !linkedInOn) {
          waiting++;
          continue;
        }
        await deps.linkedInPacer.wait();
        try {
          const posting = await fetchLinkedInPosting(job.sourceId, deps.fetcher, deps.linkedInWaits);
          if (!posting) {
            finish(job.id, [...early, { rule: "closed", effect: "drop", label: "Posting is gone", evidence: "LinkedIn says this job no longer exists" }]);
            continue;
          }
          const details = { ...job.details, ...(posting.employmentType ? { employmentType: posting.employmentType } : {}), ...(posting.companyLinkedIn ? { companyLinkedIn: posting.companyLinkedIn } : {}) };
          fetched = { description: posting.description, details, seniority: posting.seniority };
          Object.assign(input, fetched);
          if (posting.closed) early.push({ rule: "closed", effect: "drop", label: "Closed", evidence: "LinkedIn: No longer accepting applications" });
          // LinkedIn's seniority label can say "Internship" or "Director".
          early.push(...titleChecks(input, candidate).filter((r) => !early.some((e) => e.rule === r.rule)));
        } catch (err) {
          if (err instanceof LinkedInBlocked) blocked = err.message;
          waiting++;
          continue;
        }
      }
      finish(job.id, [...early, ...textChecks(input, candidate), postingPlaceCheck(input, places)].filter((r): r is CheckResult => r !== null), fetched);
    }
    progress(pending.length, pending.length, "Done");
    // Score the jobs that passed next when the automatic fit check is on, unless a fit run is already waiting.
    const autoFit = autoOn(db, "fit");
    if (passed > 0 && autoFit) queueOnce(db, "fit");

    const why = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${label} ${n}`).join(", ");
    const parts = [`${passed + dropped} checked: ${passed} passed, ${dropped} dropped${why ? ` (${why})` : ""}`];
    if (waiting) parts.push(`${waiting} LinkedIn job${waiting === 1 ? "" : "s"} wait for the next check${blocked ? ` (${blocked})` : linkedInOn ? "" : " (LinkedIn is off in Settings)"}`);
    if (passed > 0 && !autoFit) parts.push("The automatic fit check is off: press Score to score them");
    if (blocked) linkedInStopped(db, `${waiting} LinkedIn job${waiting === 1 ? "" : "s"} wait for the next check.`);
    return parts.join(". ");
  };
}
