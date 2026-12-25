/**
 * The "resume" run: the AI reads a resume you imported into a draft CV and profile, plus the questions the resume
 * leaves open (src/profile/import.ts). One request. The draft waits for your review: nothing changes your files.
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import type { ClaudeRunner } from "@/claude/cli";
import { getImport, saveDraft } from "@/db/imports";
import { notify } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { draftCv, RESUME_SYSTEM, ResumeAnswer, resumePrompt } from "@/profile/import";
import type { Handler } from "./loop";

export const ResumeParams = z.object({ importId: z.number().int().positive() });

export function resumeHandler(runner?: ClaudeRunner): Handler {
  return async ({ db, run, progress }) => {
    const { importId } = ResumeParams.parse(run.params);
    const imported = getImport(db, importId);
    if (!imported) throw new Error("That import is gone");
    progress(0, 1, `Reading ${imported.source}`);
    const answer = await askAI(
      db,
      {
        task: "resume",
        purpose: "resume",
        system: RESUME_SYSTEM,
        prompt: resumePrompt(imported.source, imported.text),
        schema: ResumeAnswer,
        model: getSetting(db, "resumeModel"),
        effort: getSetting(db, "resumeEffort") ?? undefined,
        runId: run.id,
      },
      runner,
    );
    saveDraft(db, importId, answer);
    progress(1, 1, "Done");
    const cv = draftCv(answer);
    const found = `${plural(cv.experience.length, "job")}, ${plural(cv.projects.length, "project")}, ${plural(cv.skills.reduce((n, g) => n + g.items.length, 0), "skill")}`;
    notify(db, { kind: "profile", title: "Your resume is read: review the draft", body: found, href: `/settings/import/${importId}` });
    return `Read ${imported.source}: ${found}${answer.questions.length ? `, ${plural(answer.questions.length, "question")} for you` : ""}`;
  };
}
