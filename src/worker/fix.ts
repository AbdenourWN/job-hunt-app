/**
 * The two runs behind a draft's fixes, both only when you press their button. "fix" asks Claude once for
 * suggestions and changes nothing but the list it saves. "revise" applies the ones you ticked, with no Claude: it
 * rebuilds the PDFs, runs the free checks again and saves a new draft, so the old one and its files stay.
 */
import { mkdirSync } from "node:fs";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import type { AppDb } from "@/db/client";
import { draftedByRun, getDraft, saveDraft, saveFixes, type Draft } from "@/db/drafts";
import { getJob } from "@/db/jobs";
import { notify } from "@/db/notifications";
import type { Run } from "@/db/runs";
import { getSetting } from "@/db/settings";
import { draftFiles, wordChecks } from "@/draft/build";
import { applyFixes, canSuggest, checkFixes, FixAnswer, fixPrompt, fixSystem, flagsToKeep, keepDecisions, remainingFixes, tickable, withoutCleared } from "@/draft/fix";
import { DRAFTS_DIR } from "@/draft/folder";
import { compilePdf, type Compile } from "@/draft/latex";
import { plural } from "@/lib/format";
import { droppable } from "@/draft/tailor";
import type { Cv } from "@/profile/cv";
import { hasDetailedCv, loadCv, loadDetailedCv, loadProfile } from "@/profile/load";
import type { Handler } from "./loop";

export interface FixDeps {
  runner?: ClaudeRunner;
  compile?: Compile;
  /** Where draft folders go: data/drafts by default. */
  draftsDir?: string;
}

/** The draft a run is about, with its job. */
function target(db: AppDb, run: Run) {
  const draft = getDraft(db, Number(run.params.draftId));
  const job = draft && getJob(db, draft.jobId);
  return draft && job ? { draft, job } : null;
}

/** The CV this draft shows, and the one its facts come from: a tailored draft shows its own, backed by your detailed resume. */
function cvsOf(draft: Draft): { cv: Cv; facts: Cv } {
  if (!draft.tailored) {
    const cv = loadCv();
    return { cv, facts: cv };
  }
  return { cv: draft.tailored.cv, facts: hasDetailedCv() ? loadDetailedCv() : draft.tailored.cv };
}

const GONE = "That draft no longer exists";

export function fixHandler(deps: FixDeps = {}): Handler {
  return async ({ db, run, progress }) => {
    const found = target(db, run);
    if (!found) return GONE;
    const { draft, job } = found;
    const { cv, facts } = cvsOf(draft);
    const profile = loadProfile();
    if (!canSuggest(draft, cv)) return "Nothing here that a change can fix";

    progress(0, 1, `Reading the flags on ${job.title}`);
    const answer = await askAI(
      db,
      { task: "draft", purpose: "fix", system: fixSystem(profile, facts), prompt: fixPrompt(job, draft, cv), schema: FixAnswer, model: getSetting(db, "draftModel"), effort: getSetting(db, "draftEffort") ?? undefined, runId: run.id },
      deps.runner,
    );
    const fixes = keepDecisions(checkFixes(answer, draft, cv, profile, job, facts), draft.fixes);
    saveFixes(db, draft.id, fixes);
    progress(1, 1, "Done");

    const count = plural(fixes.items.filter(tickable).length, "fix", "fixes");
    notify(db, { kind: "drafts", title: `Fixes ready: ${job.title}`, body: `${job.company} · ${count} to look at`, href: `/review/${draft.id}#fixes`, key: `fixes:${run.id}` });
    return `${count} suggested${fixes.rejected ? `, ${fixes.rejected} thrown out by the checks` : ""}`;
  };
}

export function reviseHandler(deps: FixDeps = {}): Handler {
  return async ({ db, run, progress }) => {
    // Picked up again after a restart that came once the draft was saved.
    if (draftedByRun(db, run.id).size) return "Already made";
    const found = target(db, run);
    if (!found) return GONE;
    const { draft, job } = found;
    const items = draft.fixes?.items ?? [];
    const picks = ((run.params.picks ?? []) as number[]).filter((i) => items[i] && tickable(items[i]));
    const picked = picks.map((i) => items[i]);
    if (!picked.length) return "No fixes to apply";

    const { cv, facts } = cvsOf(draft);
    const profile = loadProfile();
    const root = deps.draftsDir ?? DRAFTS_DIR();
    mkdirSync(root, { recursive: true });

    progress(0, 1, `Rebuilding the draft for ${job.title}`);
    const { letter, answers, choice, skipped } = applyFixes(draft, picked);
    const built = await draftFiles({ cv, job, letter, keywords: draft.keywords, choice, compile: deps.compile ?? compilePdf, tech: isTech(candidateOf(db)), root, mayDrop: droppable(draft.tailored) });
    const checked = [...flagsToKeep(draft.flags, picked), ...wordChecks(letter, answers, profile, facts, job), ...built.flags];
    const flags = withoutCleared(checked, draft.fixes);
    const next = { letter, answers, cv: built.choice, flags };
    // A flag you cleared stays listed for as long as the checks still find it.
    const fixes = remainingFixes(draft.fixes!, picks, { ...next, flags: checked });
    const id = saveDraft(db, { ...next, tailored: draft.tailored, jobId: job.id, runId: run.id, keywords: draft.keywords, folder: built.folder, model: draft.model, fixedFrom: draft.id, fixes });
    progress(1, 1, "Done");

    const change = `${plural(draft.flags.length, "flag")} before, ${flags.length} now`;
    notify(db, { kind: "drafts", title: `Draft fixed: ${job.title}`, body: `${job.company} · ${change}`, href: `/review/${id}`, key: `fixed:${id}` });
    return `Draft #${id} made from #${draft.id}: ${change}${skipped ? `. ${plural(skipped, "fix", "fixes")} skipped: another changed the same words` : ""}`;
  };
}
