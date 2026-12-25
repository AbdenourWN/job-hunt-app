/**
 * The "add" run: a job you pasted the link of (or its text). It reads the posting, saves the job as kept by
 * you, runs the free checks, asks the fit check for this one job, then queues its draft. When a check would
 * have dropped it, or the fit check found a deal-breaker, it stops before the draft: the page asks you.
 * Each step is saved as it ends, so a run that waits for your Claude limit carries on from there.
 */
import { askAI } from "@/ai/ask";
import type { ClaudeRunner } from "@/claude/cli";
import { candidateOf } from "@/candidate/candidate";
import { placeCheck, postingPlaceCheck, textChecks, titleChecks } from "@/checks/rules";
import { latestDraft } from "@/db/drafts";
import { addByYou, finishChecks, getJob, jobByUrl, keepJob, saveFit } from "@/db/jobs";
import { mergeParams, queueRun } from "@/db/runs";
import type { AppDb } from "@/db/client";
import type { CheckResult } from "@/db/schema";
import { activePlaces, getSetting } from "@/db/settings";
import { FitAnswer, fitPrompt, fitSystem, toFit } from "@/fit/prompt";
import { cleanUrl } from "@/lib/text";
import { closedNow } from "@/setup/gates";
import { loadProfile } from "@/profile/load";
import { fetchLinkedInPosting, LinkedInBlocked } from "@/sources/linkedin";
import type { FoundJob } from "@/sources/types";
import { AddParams, linkedInJobId, pastedJob, readJobPage, ReadError } from "@/sources/web";
import { sourceDefaults, type SourceDeps } from "./collect";
import type { Handler } from "./loop";


export interface AddDeps extends Partial<SourceDeps> {
  runner?: ClaudeRunner;
  /** What drafts still need set up, or null; tests pass their own. */
  draftsClosed?: (db: AppDb) => Promise<{ why: string } | null>;
}

/** The posting behind the link: LinkedIn's public page, or the job data in any other site's page. */
async function readLink(url: string, deps: SourceDeps): Promise<FoundJob> {
  const id = linkedInJobId(url);
  if (!id) return readJobPage(url, deps.fetcher);
  await deps.linkedInPacer.wait();
  let posting;
  try {
    posting = await fetchLinkedInPosting(id, deps.fetcher, deps.linkedInWaits);
  } catch (err) {
    if (err instanceof LinkedInBlocked) throw new ReadError(`${err.message}. The app doesn't get around that: paste the posting text instead.`);
    throw err;
  }
  if (!posting) throw new ReadError("LinkedIn says this job no longer exists.");
  if (!posting.title || !posting.company || !posting.description) throw new ReadError("LinkedIn's page didn't give the title, company or text. Paste the posting text instead.");
  return {
    ...pastedJob({ url, title: posting.title, company: posting.company, location: posting.location, text: posting.description }),
    seniority: posting.seniority,
    details: { ...(posting.employmentType ? { employmentType: posting.employmentType } : {}), ...(posting.companyLinkedIn ? { companyLinkedIn: posting.companyLinkedIn } : {}) },
  };
}

export function addHandler(deps: AddDeps = {}): Handler {
  const sources: SourceDeps = { ...sourceDefaults, ...deps };
  return async ({ db, run, progress }) => {
    const p = AddParams.parse(run.params);
    let jobId = p.jobId;

    if (!jobId) {
      progress(0, 4, "Reading the posting");
      // A link already in your jobs needs no request.
      const linkedIn = linkedInJobId(p.url);
      const known = jobByUrl(db, linkedIn ? `https://www.linkedin.com/jobs/view/${linkedIn}` : cleanUrl(p.url));
      if (known) {
        keepJob(db, known.id);
        jobId = known.id;
      } else {
        const found = p.text && p.title && p.company ? pastedJob({ url: p.url, title: p.title, company: p.company, location: p.location, text: p.text }) : await readLink(p.url, sources);
        jobId = addByYou(db, found, run.id).id;
      }
      mergeParams(db, run.id, { jobId });
    }

    let job = getJob(db, jobId)!;
    if (job.stage === "new") {
      progress(1, 4, "Free checks");
      const results = [...titleChecks(job, candidateOf(db)), placeCheck(job, activePlaces(db)), ...textChecks(job, candidateOf(db)), postingPlaceCheck(job, activePlaces(db))].filter((r): r is CheckResult => r !== null);
      finishChecks(db, job.id, results);
      job = getJob(db, jobId)!;
    }

    if (!job.fit) {
      progress(2, 4, "Fit check");
      const model = getSetting(db, "fitModel");
      const answer = await askAI(
        db,
        { task: "fit", purpose: "fit", system: fitSystem(loadProfile(), candidateOf(db)), prompt: fitPrompt([job]), schema: FitAnswer, model, effort: getSetting(db, "fitEffort") ?? undefined, runId: run.id },
        deps.runner,
      );
      const mine = answer.jobs.find((a) => a.n === 1) ?? answer.jobs[0];
      if (!mine) throw new Error("The fit check answered without this job. Try again.");
      saveFit(db, job.id, toFit(mine, model));
      job = getJob(db, jobId)!;
    }

    const score = `Scored ${job.fit!.score}`;
    if (latestDraft(db, job.id)) return `${score}. Already drafted: its draft is below`;
    const blocker = job.checks.find((c) => c.effect === "drop")?.label ?? job.fit!.dealBreaker;
    if (blocker) return `${score}. Not drafted: ${blocker}. Draft it anyway if you still want it`;

    const closed = await (deps.draftsClosed ?? ((d) => closedNow(d, "draft")))(db);
    if (closed) return `${score}. Not drafted: drafts need some setup. ${closed.why}`;

    progress(3, 4, "Draft queued");
    queueRun(db, "draft", { jobIds: [job.id] });
    return `${score}. Drafting it now`;
  };
}
