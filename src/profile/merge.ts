/**
 * Taking parts of an imported resume's draft into your CV and profile. Each part is kept, replaced by the draft's,
 * or (for lists) given the draft's new entries. Nothing is saved here: the result opens in the editors.
 */
import type { CvForm } from "./cv-form";
import type { ProfileDoc } from "./sections";

export type Pick = "keep" | "use" | "add";

export const CV_PARTS = ["header", "contact", "summaries", "skills", "experience", "projects", "education", "languages", "softSkills"] as const;
export type CvPart = (typeof CV_PARTS)[number];
/** The parts that are lists, where the draft's new entries can be added to yours. */
export const LIST_PARTS: readonly CvPart[] = ["summaries", "skills", "experience", "projects", "education", "languages", "softSkills"];

export const CV_PART_LABELS: Record<CvPart, string> = {
  header: "Header",
  contact: "Contact",
  summaries: "Summaries",
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  languages: "Languages",
  softSkills: "Soft skills",
};

const key = (...parts: string[]) => parts.map((p) => p.trim().toLowerCase().replace(/\s+/g, " ")).join("|");

/** Your entries, then the draft's that aren't among them (matched by what names them: company and role, name…). */
function added<T>(mine: T[], theirs: T[], keyOf: (x: T) => string): T[] {
  const have = new Set(mine.map(keyOf));
  return [...mine, ...theirs.filter((x) => !have.has(keyOf(x)))];
}

export function isEmptyPart(cv: CvForm, part: CvPart): boolean {
  switch (part) {
    case "header":
      return !cv.name.trim() && !cv.headline.trim();
    case "contact":
      return !cv.contact.location.trim() && !cv.contact.email.trim() && !cv.contact.phone.trim() && !cv.contact.links.length;
    case "summaries":
      return !cv.summaries.some((s) => s.text.trim());
    default:
      return !(cv[part] as unknown[]).length;
  }
}

/** True when a part says the same in both, whatever its ids, bold marks and shown lines. */
export function samePart(a: CvForm, b: CvForm, part: CvPart): boolean {
  const words = (cv: CvForm) =>
    JSON.stringify(part === "header" ? [cv.name, cv.headline] : cv[part], (k, v) => (k === "id" || k === "show" ? undefined : typeof v === "string" ? v.replace(/\*\*/g, "").trim() : v));
  return words(a) === words(b);
}

/** The pick each part starts with: the draft's where yours is empty, yours where you have something. */
export function defaultPicks(mine: CvForm, draft: CvForm): Record<CvPart, Pick> {
  return Object.fromEntries(CV_PARTS.map((p) => [p, isEmptyPart(mine, p) && !isEmptyPart(draft, p) ? "use" : "keep"])) as Record<CvPart, Pick>;
}

/** For your detailed resume, where more is better: everything new is added, or all of it when you have none yet. Your name and contact details stay your CV's. */
export function detailedPicks(hasOne: boolean, draft: CvForm): Record<CvPart, Pick> {
  const pick = (p: CvPart): Pick => (!LIST_PARTS.includes(p) || isEmptyPart(draft, p) ? "keep" : hasOne ? "add" : "use");
  return Object.fromEntries(CV_PARTS.map((p) => [p, pick(p)])) as Record<CvPart, Pick>;
}

/** Your entries, each with the draft's new lines for it, then the draft's other entries. */
function joined<T extends { lines: string[]; show: number }>(mine: T[], theirs: T[], keyOf: (x: T) => string): T[] {
  const withNew = mine.map((m) => {
    const lines = added(m.lines, theirs.filter((t) => keyOf(t) === keyOf(m)).flatMap((t) => t.lines), (l) => key(l.replace(/\*\*/g, "")));
    return { ...m, lines };
  });
  return added(withNew, theirs, keyOf);
}

/** `detailed`: into your detailed resume, where "add" also brings an entry's new lines. */
export function mergeCv(mine: CvForm, draft: CvForm, picks: Record<CvPart, Pick>, detailed = false): CvForm {
  const addEntries = detailed ? joined : added;
  const out: CvForm = structuredClone(mine);
  for (const part of CV_PARTS) {
    const pick = picks[part];
    if (pick === "keep") continue;
    const add = pick === "add";
    switch (part) {
      case "header":
        out.name = draft.name;
        out.headline = draft.headline;
        break;
      case "contact":
        out.contact = structuredClone(draft.contact);
        break;
      case "summaries": {
        const real = mine.summaries.filter((s) => s.text.trim());
        out.summaries = add ? added(real, draft.summaries, (s) => key(s.text)) : structuredClone(draft.summaries);
        break;
      }
      case "skills":
        if (!add) out.skills = structuredClone(draft.skills);
        else {
          // A group you both have gets the draft's skills you don't list; other groups are added.
          const groups = structuredClone(mine.skills);
          for (const g of draft.skills) {
            const same = groups.find((x) => key(x.label) === key(g.label));
            if (same) same.items = added(same.items, g.items, (i) => key(i));
            else groups.push(structuredClone(g));
          }
          out.skills = groups;
        }
        break;
      case "experience":
        out.experience = add ? addEntries(mine.experience, draft.experience, (e) => key(e.company, e.role)) : structuredClone(draft.experience);
        break;
      case "projects":
        out.projects = add ? addEntries(mine.projects, draft.projects, (p) => key(p.name)) : structuredClone(draft.projects);
        break;
      case "education":
        out.education = add ? added(mine.education, draft.education, (e) => key(e.degree, e.school)) : structuredClone(draft.education);
        break;
      case "languages":
      case "softSkills":
        out[part] = add ? added(mine[part], draft[part], (x) => key(x)) : [...draft[part]];
        break;
    }
  }
  return out;
}

/** For the profile: the intro and each section, by its title. */
export function profileKeys(mine: ProfileDoc, draft: ProfileDoc): string[] {
  const titles = [...mine.sections, ...draft.sections].map((s) => s.title);
  return ["intro", ...titles.filter((t, i) => titles.findIndex((x) => key(x) === key(t)) === i)];
}

const sectionOf = (doc: ProfileDoc, title: string) => doc.sections.find((s) => key(s.title) === key(title));
export const profileText = (doc: ProfileDoc, k: string) => (k === "intro" ? doc.intro : sectionOf(doc, k)?.body ?? "");

export function defaultProfilePicks(mine: ProfileDoc, draft: ProfileDoc): Record<string, Pick> {
  return Object.fromEntries(profileKeys(mine, draft).map((k) => [k, !profileText(mine, k).trim() && profileText(draft, k).trim() ? "use" : "keep"]));
}

/** Your profile with the picked parts taken from the draft. A new section goes at the end. */
export function mergeProfile(mine: ProfileDoc, draft: ProfileDoc, picks: Record<string, Pick>): ProfileDoc {
  const out: ProfileDoc = structuredClone(mine);
  for (const [k, pick] of Object.entries(picks)) {
    if (pick !== "use") continue;
    const text = profileText(draft, k);
    if (k === "intro") out.intro = text;
    else {
      const have = sectionOf(out, k);
      if (have) have.body = text;
      else out.sections.push({ title: sectionOf(draft, k)?.title ?? k, body: text });
    }
  }
  return out;
}
