/**
 * The line under your name on one job's CV and letter. Recruiters search their system by job title, so it names the
 * role you're applying for, in the posting's words. Claude proposes it and the code checks it: your past job titles
 * never change, and a title that claims a level or a technology you don't have isn't used.
 */
import type { Candidate } from "@/candidate/words";
import { titleChecks } from "@/checks/rules";
import type { Job } from "@/db/jobs";
import type { DraftFlag } from "@/db/schema";
import { normalize } from "@/lib/text";
import type { Cv } from "@/profile/cv";
import { hasTerm } from "./review";

export const MAX_TITLE_CHARS = 60;

/** Your headline with this job's title in place of its first part: "Engineer | AI & Data" → "Data Engineer | AI & Data". */
export function headlineFor(cv: Cv, title?: string): string {
  if (!title) return cv.headline;
  const [, ...rest] = cv.headline.split("|");
  return [title, ...rest.map((r) => r.trim()).filter(Boolean)].join(" | ");
}

// "Back-End", "back end" and "backend" are one word here, as are "full stack" and "fullstack".
const wordsOf = (text: string) => normalize(text).replace(/\b(back|front) end\b/g, "$1end").replace(/\bfull stack\b/g, "fullstack").split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean);

/** Everything your CV says, as text. */
const cvText = (cv: Cv) => JSON.stringify([cv.headline, cv.summaries, cv.skills, cv.experience, cv.projects, cv.education]);

/** The proposed title when it holds, or why it doesn't. */
export function checkTitle(proposed: string, job: Pick<Job, "title" | "description" | "seniority">, keywords: string[], cv: Cv, c: Candidate): { title?: string; flags: DraftFlag[] } {
  const title = proposed.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  if (!title) return { flags: [] };
  const no = (why: string) => ({ flags: [{ check: "choice" as const, label: `Your own headline is used: ${why}`, evidence: title }] });
  if (title.length > MAX_TITLE_CHARS) return no("the title proposed for this job is too long");
  // From the posting's title, or a phrase of its text (some job sites change the title).
  const words = wordsOf(title);
  const inTitle = new Set(wordsOf(job.title));
  const text = ` ${wordsOf(job.description ?? "").join(" ")} `;
  if (!words.length || !(words.every((w) => inTitle.has(w)) || text.includes(` ${words.join(" ")} `))) return no("the title proposed for this job isn't the posting's");
  if (titleChecks({ title, location: null, countries: [], workMode: null, seniority: null, description: null, details: {} }, c).some((r) => r.rule === "senior")) return no("the job's title claims a level you aren't looking for");
  const own = cvText(cv);
  const lacking = keywords.find((k) => hasTerm(title, k) && !hasTerm(own, k));
  if (lacking) return no(`the job's title names ${lacking}, which your CV doesn't`);
  return { title, flags: [] };
}
