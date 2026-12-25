/**
 * The "draft" run: for each job, one Claude request with the posting, then the code checks Claude's
 * choices, builds the CV and the letter as PDFs (one page each), runs the free checks and saves it all.
 * By itself it drafts the best scored jobs, your focus countries first (score at least draftMinScore, up to draftsPerDay a day);
 * with params.jobIds it drafts the jobs you chose. Each draft is saved as soon as it is made, so a run
 * cut short carries on with the jobs left.
 */
import { mkdirSync } from "node:fs";
import { askAI } from "@/ai/ask";
import type { ClaudeRunner } from "@/claude/cli";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import type { AppDb } from "@/db/client";
import { draftedByRun, draftsToday, jobsById, jobsToDraft, saveDraft, savedQuestions } from "@/db/drafts";
import type { Job } from "@/db/jobs";
import { notify } from "@/db/notifications";
import { CV_MODES, getSetting } from "@/db/settings";
import { draftFiles, wordChecks } from "@/draft/build";
import { checkChoice, defaultChoice } from "@/draft/cv";
import { droppable, tailorCv } from "@/draft/tailor";
import { compilePdf, type Compile } from "@/draft/latex";
import { DRAFTS_DIR } from "@/draft/folder";
import { plural } from "@/lib/format";
import { writeIn } from "@/draft/language";
import { checkTitle } from "@/draft/headline";
import { DraftAnswer, draftPrompt, draftSystem, MAX_KEYWORDS, TailoredAnswer } from "@/draft/prompt";
import { loadCv, loadDetailedCv, loadProfile } from "@/profile/load";
import { DRAFT_MIN_ODDS } from "@/db/freshness";
import type { Freshness } from "@/db/schema";
import { lookBeforeDraft } from "./freshness";
import type { Handler } from "./loop";

export interface DraftDeps {
  runner?: ClaudeRunner;
  compile?: Compile;
  /** Where draft folders go: data/drafts by default. */
  draftsDir?: string;
  /** Looks again, just before an automatic draft, at whether the job is still open; tests pass a fake. */
  look?: (db: AppDb, job: Job) => Promise<Freshness | null>;
}

/** The scored jobs a draft run would draft by itself now, within today's allowance. */
export function draftsDue(db: AppDb): Job[] {
  const left = getSetting(db, "draftsPerDay") - draftsToday(db);
  return left > 0 ? jobsToDraft(db, getSetting(db, "draftMinScore")).slice(0, left) : [];
}

export function draftHandler(deps: DraftDeps = {}): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const asked = Array.isArray(run.params.jobIds) ? (run.params.jobIds as number[]) : null;
    const done = draftedByRun(db, run.id);
    const todo = (asked ? jobsById(db, asked) : draftsDue(db)).filter((j) => !done.has(j.id));
    if (!todo.length) {
      if (asked) return "No jobs to draft: they are dropped or already drafted by this run";
      const waiting = jobsToDraft(db, getSetting(db, "draftMinScore")).length;
      return waiting ? `Today's ${getSetting(db, "draftsPerDay")} drafts are made; ${waiting} jobs wait for tomorrow` : "No jobs to draft";
    }

    // Your CV to choose lines from, or your detailed resume to write from: this run's own choice, else your setting.
    const mode = CV_MODES.find((m) => m === run.params.mode) ?? getSetting(db, "cvMode");
    const detailed = mode === "tailored";
    const cv = detailed ? loadDetailedCv() : loadCv();
    const profile = loadProfile();
    const system = draftSystem(profile, cv, savedQuestions(db), candidateOf(db), detailed);
    const model = getSetting(db, "draftModel");
    const effort = getSetting(db, "draftEffort") ?? undefined;
    const compile = deps.compile ?? compilePdf;
    const root = deps.draftsDir ?? DRAFTS_DIR();
    mkdirSync(root, { recursive: true });
    let drafted = 0;
    let flagged = 0;
    let noPdf = 0;
    let closed = 0;

    for (const [i, job] of todo.entries()) {
      if (stopWanted()) break;
      progress(i, todo.length, `Drafting ${job.title} at ${job.company}`);
      // A job you chose is drafted whatever; one the run picked must still be open, as far as a free look tells.
      if (!asked) {
        const fresh = await (deps.look ?? lookBeforeDraft)(db, job);
        if (fresh && fresh.odds < DRAFT_MIN_ODDS) {
          closed++;
          continue;
        }
      }
      const lang = writeIn(job, candidateOf(db));
      const ask = { task: "draft", purpose: "draft", system, prompt: draftPrompt(job, lang), model, effort, runId: run.id } as const;
      const chosen = detailed ? null : await askAI(db, { ...ask, schema: DraftAnswer }, deps.runner);
      const written = detailed ? await askAI(db, { ...ask, schema: TailoredAnswer }, deps.runner) : null;
      const answer = (chosen ?? written)!;
      answer.answers = answer.answers.slice(0, 3);
      answer.keywords = [...new Set(answer.keywords.map((k) => k.trim()).filter(Boolean))].slice(0, MAX_KEYWORDS);

      const letter = lang === "en" ? answer.letter : { ...answer.letter, lang };

      const made = written && tailorCv(cv, profile, written.cv, answer.keywords);
      const shown = made?.tailored.cv ?? cv;
      const checked = made ? { choice: defaultChoice(shown), flags: made.flags } : checkChoice(cv, chosen!.cv);
      const top = checkTitle(answer.cv.title, job, answer.keywords, cv, candidateOf(db));
      if (top.title) checked.choice.title = top.title;
      const built = await draftFiles({ cv: shown, job, letter, keywords: answer.keywords, choice: checked.choice, compile, tech: isTech(candidateOf(db)), root, mayDrop: droppable(made?.tailored) });
      if (built.failed) noPdf++;
      const flags = [...checked.flags, ...top.flags, ...wordChecks(letter, answer.answers, profile, cv, job), ...built.flags];

      const draftId = saveDraft(db, { jobId: job.id, runId: run.id, cv: built.choice, tailored: made?.tailored, letter, answers: answer.answers, keywords: answer.keywords, folder: built.folder, flags, model });
      notify(db, { kind: "drafts", title: `Draft ready: ${job.title}`, body: `${job.company}${flags.length ? ` · ${plural(flags.length, "flag")} to look at` : ""}`, href: `/jobs/${job.id}`, key: `draft:${draftId}` });
      drafted++;
      flagged += flags.length;
    }
    progress(drafted, todo.length, "Done");

    const parts = [`${drafted} drafted${flagged ? ` (${flagged} flag${flagged > 1 ? "s" : ""} to look at)` : ""}`];
    if (closed) parts.push(`${plural(closed, "job")} skipped: probably closed`);
    if (noPdf) parts.push(`${noPdf} without PDFs: LaTeX failed, see the draft's flags`);
    if (!asked) {
      const waiting = jobsToDraft(db, getSetting(db, "draftMinScore")).length;
      if (waiting) parts.push(`${waiting} more job${waiting > 1 ? "s" : ""} scored ${getSetting(db, "draftMinScore")} or more ${waiting > 1 ? "are" : "is"} waiting`);
    }
    return parts.join(". ");
  };
}
