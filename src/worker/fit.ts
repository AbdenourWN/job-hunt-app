/**
 * The "fit" run: scores every "checked" job with Claude, 15 per request. Each answer is saved as soon as
 * it comes, so a run cut short (a stop, your usage limit, the daily cap) carries on with the jobs not yet
 * scored. A job missing from Claude's answer stays "checked" for the next fit run.
 *
 * With `again` (when you asked to fit-check all jobs again), it also scores again every "scored" job whose
 * score is older than that: after a cut it carries on with the rest, never paying twice for one job. Drafted
 * jobs keep their score.
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import type { ClaudeRunner } from "@/claude/cli";
import { jobsAt, saveFit, scoredSince } from "@/db/jobs";
import { notify } from "@/db/notifications";
import { queueOnce } from "@/db/runs";
import { autoOn, getSetting } from "@/db/settings";
import { jobFacts } from "@/fit/facts";
import { FIT_BATCH, FitAnswer, fitPrompt, fitSystem, toFit } from "@/fit/prompt";
import { plural } from "@/lib/format";
import { candidateOf } from "@/candidate/candidate";
import { loadProfile } from "@/profile/load";
import { draftsDue } from "./draft";
import type { Handler } from "./loop";

export const FitParams = z.object({ again: z.iso.datetime().optional() });

export function fitHandler(runner?: ClaudeRunner): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const { again } = FitParams.parse(run.params ?? {});
    // A job you already sent needs no score: nothing is paid for one.
    const pending = [...jobsAt(db, "checked"), ...(again ? jobsAt(db, "scored").filter((j) => !j.fit || j.fit.at < again) : [])].filter((j) => !j.sentAt);
    if (!pending.length) return "No jobs to score";
    const system = fitSystem(loadProfile(), candidateOf(db));
    const model = getSetting(db, "fitModel");
    const effort = getSetting(db, "fitEffort") ?? undefined;
    let scored = 0;
    let dropped = 0;
    let missing = 0;

    for (let i = 0; i < pending.length; i += FIT_BATCH) {
      if (stopWanted()) break;
      progress(i, pending.length, "Scoring jobs");
      const batch = pending.slice(i, i + FIT_BATCH);
      const answer = await askAI(db, { task: "fit", purpose: "fit", system, prompt: fitPrompt(batch, (job) => jobFacts(db, job)), schema: FitAnswer, model, effort, runId: run.id }, runner);
      const byNumber = new Map(answer.jobs.map((a) => [a.n, a]));
      batch.forEach((job, k) => {
        const a = byNumber.get(k + 1);
        if (!a) return void missing++;
        const fit = toFit(a, model);
        saveFit(db, job.id, fit);
        if (fit.dealBreaker) dropped++;
        else scored++;
      });
    }
    progress(scored + dropped + missing, pending.length, "Done");

    // Counted from the table: a run that waited for the cap carries on with new counters.
    const min = getSetting(db, "draftMinScore");
    const best = scoredSince(db, run.queuedAt, min);
    if (best.length) notify(db, { kind: "fits", title: `${plural(best.length, "job")} scored ${min} or more`, body: `${best.length > 1 ? "Best: " : ""}${best[0].title} at ${best[0].company} (${best[0].fit?.score})`, href: best.length > 1 ? "/?tab=best" : `/jobs/${best[0].id}` });

    const parts = [`${scored} scored, ${dropped} dropped for a deal-breaker`];
    if (missing) parts.push(`${missing} missing from Claude's answer, left for the next fit run`);
    // Drafts follow only when the automatic drafts are on: otherwise you pick the jobs to draft.
    if (autoOn(db, "draft") && draftsDue(db).length && queueOnce(db, "draft")) parts.push("Drafts queued for the best ones");
    return parts.join(". ");
  };
}
