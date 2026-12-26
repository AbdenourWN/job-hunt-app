/**
 * Checking a resume before it's saved: the rows the page shows, what each holds in a few lines, and what still
 * needs you. The same checks run again on the server when it's saved.
 */
import { Cv } from "./cv";
import { describePath, fromForm, issuesForForm, type CvForm } from "./cv-form";
import { isEmptyPart, mergeCv, samePart, type CvPart, type Pick } from "./merge";
import type { FieldIssue } from "./save";
import type { ProfileDoc } from "./sections";

export const REVIEW_ROWS = ["person", "background", "experience", "skills", "projects", "education", "summaries", "languages", "profile"] as const;
export type ReviewRow = (typeof REVIEW_ROWS)[number];

/** The parts of the CV behind each row. The one line and the profile aren't on the CV. */
export const ROW_PARTS: Record<ReviewRow, readonly CvPart[]> = {
  person: ["header", "contact"],
  background: [],
  experience: ["experience"],
  skills: ["skills"],
  projects: ["projects"],
  education: ["education"],
  summaries: ["summaries"],
  languages: ["languages", "softSkills"],
  profile: [],
};

/** Which row holds a place in the CV: "contact.phone" is in the first one. Null for a problem with the whole. */
export function rowOf(path: string): ReviewRow | null {
  const top = path.split(".")[0];
  if (!top) return null;
  if (["name", "signAs", "headline", "contact"].includes(top)) return "person";
  if (top === "softSkills") return "languages";
  return REVIEW_ROWS.find((r) => r === top) ?? null;
}

const EMPTY = "must not be empty";

/** A problem in a sentence that says where it is. */
export function problemText({ path, message }: FieldIssue): string {
  if (!path || path === "profile" || path === "background") return message;
  if (path === "skills" || path === "skills.0.items") return "Add your skills.";
  if (path === "summaries" || (/^summaries\.\d+\.text$/.test(path) && message === EMPTY)) return "Write a summary for the top of your CV.";
  const field = FIELD[path];
  if (field) return message === EMPTY ? `Add ${field}.` : `${field[0].toUpperCase()}${field.slice(1)} ${message}.`;
  const where = path.endsWith(".lines") || path.endsWith(".items") ? path.slice(0, path.lastIndexOf(".")) : path;
  return `${describePath(where)} ${message}.`;
}

/** What the CV, the one line and the profile still need, each at its place on the page. */
export function reviewIssues(cv: CvForm, background: string, profile: ProfileDoc): FieldIssue[] {
  const checked = Cv.safeParse(fromForm(cv));
  const issues = checked.success ? [] : issuesForForm(checked.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })), cv);
  if (background.trim().length < 3) issues.push({ path: "background", message: "Say your experience in one line." });
  if (!profile.intro.trim() && !profile.sections.some((s) => s.body.trim())) issues.push({ path: "profile", message: "Write a line or two about who you are." });
  return issues;
}

const FIELD: Record<string, string> = { name: "your name", headline: "your headline", "contact.location": "where you live", "contact.phone": "your phone", "contact.email": "your email" };

/** What a row still needs, short: "your phone and your email". Empty when nothing. */
export function rowNeeds(row: ReviewRow, issues: FieldIssue[]): string {
  const mine = issues.filter((i) => rowOf(i.path) === row);
  const missing = mine.filter((i) => FIELD[i.path] && i.message === EMPTY).map((i) => FIELD[i.path]);
  const others = mine.filter((i) => !(FIELD[i.path] && i.message === EMPTY));
  if (others.length > 1) return `${mine.length} things need fixing.`;
  const add = missing.length > 1 ? `Add ${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}.` : missing.length ? `Add ${missing[0]}.` : "";
  return [add, ...others.map(problemText)].filter(Boolean).join(" ");
}

/**
 * What setup starts from: your files without the empty sections of a new profile, because its next steps ask about
 * those. Blank pages also get a first skill group, so there's a box to type in.
 */
export function forSetup<T extends { mine: Side }>(data: T, blank: boolean): T {
  const { cv, profile } = data.mine;
  const skills = blank && !cv.skills.length ? [{ label: "Main skills", items: [] }] : cv.skills;
  return { ...data, mine: { ...data.mine, cv: { ...cv, skills }, profile: { ...profile, sections: profile.sections.filter((s) => s.body.trim()) } } };
}

const cut = (s: string, n = 150) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
const first = (items: string[], n: number) => (items.length > n ? [...items.slice(0, n), `and ${items.length - n} more`] : items);
const words = (items: string[], n: number) => (items.length > n ? `${items.slice(0, n).join(", ")} and ${items.length - n} more` : items.join(", "));

/** What a row holds, in a few lines. Empty when it holds nothing. */
export function rowLines(row: ReviewRow, cv: CvForm, background: string, profile: ProfileDoc): string[] {
  switch (row) {
    case "person": {
      const links = cv.contact.links.length;
      return [cv.headline, [cv.contact.email, cv.contact.phone, cv.contact.location, links ? `${links} link${links === 1 ? "" : "s"}` : ""].filter((x) => x.trim()).join(", ")].filter((x) => x.trim());
    }
    case "background":
      return background.trim() ? [background.trim()] : [];
    case "experience":
      return first(cv.experience.map((e) => [[e.role, e.company].filter((x) => x.trim()).join(" at "), e.dates].filter((x) => x.trim()).join(", ")), 5);
    case "skills": {
      const all = cv.skills.flatMap((g) => g.items);
      return all.length ? [words(all, 8)] : [];
    }
    case "projects":
      return cv.projects.length ? [words(cv.projects.map((p) => p.name || "Project"), 5)] : [];
    case "education":
      return first(cv.education.map((e) => [e.degree, e.school, e.dates].filter((x) => x.trim()).join(", ")), 3);
    case "summaries":
      return cv.summaries.filter((s) => s.text.trim()).map((s) => cut(s.text, 130));
    case "languages":
      return [cv.languages.join(", "), cv.softSkills.join(", ")].filter(Boolean);
    case "profile": {
      const filled = profile.sections.filter((s) => s.body.trim()).map((s) => s.title);
      return [cut(profile.intro), filled.length ? `With: ${filled.join(", ")}` : ""].filter((x) => x.trim());
    }
  }
}

export interface Side {
  cv: CvForm;
  profile: ProfileDoc;
  background: string;
}

/** Your profile with every empty part filled from the resume, and the parts you both have from whichever you pick. */
export function pickProfile(mine: ProfileDoc, theirs: ProfileDoc, pick: "keep" | "use"): ProfileDoc {
  const key = (t: string) => t.trim().toLowerCase();
  const over = (a: string, b: string) => (b.trim() && (pick === "use" || !a.trim()) ? b : a);
  const sections = mine.sections.map((s) => ({ ...s, body: over(s.body, theirs.sections.find((t) => key(t.title) === key(s.title))?.body ?? "") }));
  return { intro: over(mine.intro, theirs.intro), sections: [...sections, ...theirs.sections.filter((t) => t.body.trim() && !mine.sections.some((s) => key(s.title) === key(t.title)))] };
}

/** Whether both sides say something different here, so you have to pick. */
export function differs(row: ReviewRow, mine: Side, theirs: Side): boolean {
  if (row === "background") return !!mine.background.trim() && !!theirs.background.trim() && mine.background.trim() !== theirs.background.trim();
  if (row === "profile") return JSON.stringify(pickProfile(mine.profile, theirs.profile, "keep")) !== JSON.stringify(pickProfile(mine.profile, theirs.profile, "use"));
  return ROW_PARTS[row].some((p) => !isEmptyPart(mine.cv, p) && !isEmptyPart(theirs.cv, p) && !samePart(mine.cv, theirs.cv, p));
}

/** One row as this pick makes it: yours, the resume's, or yours with what's new. What only one side has always stays. */
export function pickRow(row: ReviewRow, mine: Side, theirs: Side, pick: Pick, detailed: boolean): Partial<Side> & { cvPatch?: Partial<CvForm> } {
  if (row === "background") return { background: pick === "use" || !mine.background.trim() ? theirs.background || mine.background : mine.background };
  if (row === "profile") return { profile: pickProfile(mine.profile, theirs.profile, pick === "use" ? "use" : "keep") };
  const patch: Partial<CvForm> = {};
  for (const part of ROW_PARTS[row]) {
    const real: Pick = isEmptyPart(theirs.cv, part) ? "keep" : isEmptyPart(mine.cv, part) ? "use" : pick;
    const keepAll = Object.fromEntries(["header", "contact", "summaries", "skills", "experience", "projects", "education", "languages", "softSkills"].map((p) => [p, "keep"])) as Record<CvPart, Pick>;
    const cv = mergeCv(mine.cv, theirs.cv, { ...keepAll, [part]: real }, detailed);
    if (part === "header") Object.assign(patch, { name: cv.name, signAs: cv.signAs, headline: cv.headline });
    else Object.assign(patch, { [part]: cv[part] });
  }
  return { cvPatch: patch };
}
