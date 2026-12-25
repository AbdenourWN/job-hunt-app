/**
 * The CV as the editor holds it: every text a plain string (empty while you type), the summaries as a list. It
 * becomes the private/cv.json shape on save; the ids of jobs and projects are kept, and made for new ones.
 */
import type { Cv } from "@/profile/cv";
import type { FieldIssue } from "@/profile/save";

export interface LinkForm {
  label: string;
  url: string;
}

export interface CvForm {
  name: string;
  signAs: string;
  headline: string;
  contact: { location: string; phone: string; email: string; links: LinkForm[] };
  summaries: { id: string; text: string }[];
  skills: { label: string; items: string[] }[];
  experience: { id: string; role: string; company: string; place: string; dates: string; show: number; lines: string[] }[];
  projects: { id: string; name: string; links: LinkForm[]; show: number; lines: string[] }[];
  education: { degree: string; school: string; dates: string }[];
  languages: string[];
  softSkills: string[];
}

export const EMPTY_CV: CvForm = {
  name: "",
  signAs: "",
  headline: "",
  contact: { location: "", phone: "", email: "", links: [] },
  summaries: [{ id: "main", text: "" }],
  skills: [],
  experience: [],
  projects: [],
  education: [],
  languages: [],
  softSkills: [],
};

export function toForm(cv: Cv): CvForm {
  return {
    name: cv.name,
    signAs: cv.signAs ?? "",
    headline: cv.headline,
    contact: { ...cv.contact, links: cv.contact.links.map((l) => ({ ...l })) },
    summaries: Object.entries(cv.summaries).map(([id, text]) => ({ id, text })),
    skills: cv.skills.map((s) => ({ label: s.label, items: [...s.items] })),
    experience: cv.experience.map((e) => ({ ...e, place: e.place ?? "", lines: [...e.lines] })),
    projects: cv.projects.map((p) => ({ ...p, links: p.links.map((l) => ({ ...l })), lines: [...p.lines] })),
    education: cv.education.map((e) => ({ ...e })),
    languages: [...cv.languages],
    softSkills: [...cv.softSkills],
  };
}

/** Lowercase letters, digits and dashes, as the CV's ids need. */
export function slug(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "item"
  );
}

/** An id for a new entry, unique among the others ("acme", then "acme-2"). */
function uniqueId(base: string, taken: Set<string>): string {
  let id = slug(base);
  for (let n = 2; taken.has(id); n++) id = `${slug(base)}-${n}`;
  taken.add(id);
  return id;
}

/** The key each summary row is saved under: its name made valid, and unique ("backend", "backend-2"). */
export function summaryKeys(form: CvForm): string[] {
  const taken = new Set<string>();
  return form.summaries.map((s) => uniqueId(s.id || "summary", taken));
}

/** The private/cv.json shape. Blank lines and empty chips are dropped; checking is left to the CV shape. */
export function fromForm(form: CvForm): unknown {
  const taken = new Set([...form.experience, ...form.projects].map((e) => e.id).filter(Boolean));
  const lines = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
  const links = (l: LinkForm[]) => l.filter((x) => x.label.trim() || x.url.trim()).map((x) => ({ label: x.label.trim(), url: x.url.trim() }));
  return {
    name: form.name,
    ...(form.signAs.trim() ? { signAs: form.signAs } : {}),
    headline: form.headline,
    contact: { location: form.contact.location, phone: form.contact.phone, email: form.contact.email.trim(), links: links(form.contact.links) },
    summaries: Object.fromEntries(summaryKeys(form).map((key, i) => [key, form.summaries[i].text])),
    skills: form.skills.filter((s) => s.label.trim() || s.items.length).map((s) => ({ label: s.label, items: s.items })),
    experience: form.experience.map((e) => ({ id: e.id || uniqueId(e.company || e.role || "job", taken), role: e.role, company: e.company, place: e.place.trim() ? e.place : null, dates: e.dates, show: e.show, lines: lines(e.lines) })),
    projects: form.projects.map((p) => ({ id: p.id || uniqueId(p.name || "project", taken), name: p.name, links: links(p.links), show: p.show, lines: lines(p.lines) })),
    education: form.education,
    languages: form.languages,
    softSkills: form.softSkills,
  };
}

/**
 * The CV shape names a summary by its id ("summaries.backend"); the editor shows them in a list, so point the
 * problem at its row ("summaries.0.text").
 */
export function issuesForForm(issues: FieldIssue[], form: CvForm): FieldIssue[] {
  return issues.map((i) => {
    const m = /^summaries\.([^.]+)$/.exec(i.path);
    if (!m) return i;
    const at = summaryKeys(form).indexOf(m[1]);
    return at >= 0 ? { ...i, path: `summaries.${at}.text` } : i;
  });
}

const PARTS: Record<string, string> = {
  name: "Name",
  signAs: "Signed as",
  headline: "Headline",
  location: "Location",
  phone: "Phone",
  email: "Email",
  label: "Label",
  url: "Address",
  text: "Text",
  items: "Skills",
  role: "Role",
  company: "Company",
  place: "Place",
  dates: "Dates",
  show: "Lines on the CV",
  lines: "Lines",
  degree: "Degree",
  school: "School",
};

/** A place in the CV, in words: "experience.1.show" → "Job 2 · Lines on the CV". */
export function describePath(path: string): string {
  const bits = path.split(".");
  const out: string[] = [];
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    const n = Number(bits[i + 1]);
    const numbered = (word: string) => {
      if (Number.isInteger(n)) {
        out.push(`${word} ${n + 1}`);
        i++;
      } else out.push(word);
    };
    if (b === "contact") out.push("Contact");
    else if (b === "links") numbered("Link");
    else if (b === "summaries") numbered("Summary");
    else if (b === "skills") numbered("Skill group");
    else if (b === "experience") numbered("Job");
    else if (b === "projects") numbered("Project");
    else if (b === "education") numbered("Education");
    else if (b === "languages") numbered("Language");
    else if (b === "softSkills") numbered("Soft skill");
    else if (b === "lines") numbered("Line");
    else if (b === "items") numbered("Skill");
    else out.push(PARTS[b] ?? b);
  }
  return out.join(" · ");
}

/**
 * The editor's start from a cv.json that fails the check: as much of it as reads, so you can fix it in the form
 * instead of losing it. An unreadable file starts the editor empty (saving keeps the old file in history).
 */
export function looseForm(json: unknown): CvForm {
  if (!json || typeof json !== "object") return EMPTY_CV;
  const j = json as Record<string, unknown>;
  const arr = <T>(v: unknown, map: (x: Record<string, unknown>) => T): T[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").map((x) => map(x as Record<string, unknown>)) : []);
  const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  const num = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 1);
  const link = (x: Record<string, unknown>) => ({ label: str(x.label), url: str(x.url) });
  const contact = (j.contact && typeof j.contact === "object" ? j.contact : {}) as Record<string, unknown>;
  const summaries = j.summaries && typeof j.summaries === "object" && !Array.isArray(j.summaries) ? Object.entries(j.summaries as Record<string, unknown>).map(([id, text]) => ({ id, text: str(text) })) : [];
  return {
    name: str(j.name),
    signAs: str(j.signAs),
    headline: str(j.headline),
    contact: { location: str(contact.location), phone: str(contact.phone), email: str(contact.email), links: arr(contact.links, link) },
    summaries: summaries.length ? summaries : EMPTY_CV.summaries,
    skills: arr(j.skills, (x) => ({ label: str(x.label), items: strs(x.items) })),
    experience: arr(j.experience, (x) => ({ id: str(x.id), role: str(x.role), company: str(x.company), place: str(x.place), dates: str(x.dates), show: num(x.show), lines: strs(x.lines) })),
    projects: arr(j.projects, (x) => ({ id: str(x.id), name: str(x.name), links: arr(x.links, link), show: num(x.show), lines: strs(x.lines) })),
    education: arr(j.education, (x) => ({ degree: str(x.degree), school: str(x.school), dates: str(x.dates) })),
    languages: strs(j.languages),
    softSkills: strs(j.softSkills),
  };
}
