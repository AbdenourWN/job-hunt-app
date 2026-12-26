/**
 * Importing a resume: what the AI is asked, the shape of its answer, and how the answer becomes a draft for the
 * editors. The AI may only use what the resume says; what it doesn't say comes back as questions for you.
 */
import { z } from "zod";
import { slug, type CvForm } from "@/profile/cv-form";
import { SUGGESTED_SECTIONS, type ProfileDoc } from "./sections";

/** The most resume text one request sends: a long two-page resume is about 8,000 characters. */
export const MAX_RESUME_CHARS = 40_000;

const S = z.string();
const Link = z.object({ label: S, url: S });

/** Every field is required (empty when the resume doesn't say), so any AI can answer in this exact shape. */
export const ResumeAnswer = z.object({
  cv: z.object({
    name: S,
    headline: S,
    contact: z.object({ location: S, phone: S, email: S, links: z.array(Link) }),
    summaries: z.array(z.object({ name: S, text: S, fromResume: z.boolean() })),
    skills: z.array(z.object({ label: S, items: z.array(S) })),
    experience: z.array(z.object({ role: S, company: S, place: S, dates: S, lines: z.array(S) })),
    projects: z.array(z.object({ name: S, links: z.array(Link), lines: z.array(S) })),
    education: z.array(z.object({ degree: S, school: S, dates: S })),
    languages: z.array(S),
    softSkills: z.array(S),
  }),
  profile: z.object({ intro: S, sections: z.array(z.object({ title: S, body: S })) }),
  /** Their experience in one line, as "a ...". Empty when the resume doesn't show any. */
  background: S,
  questions: z.array(S),
});
export type ResumeAnswer = z.infer<typeof ResumeAnswer>;

/** A saved draft: one read before 0.10.0 has no line about the person's experience. */
export const SavedAnswer = ResumeAnswer.extend({ background: S.default("") });

export const RESUME_SYSTEM = `You turn a resume into structured data for a job-hunt app. The app builds CVs from it and an AI judges jobs with the profile, so a wrong fact costs the person interviews.

Rules:
1. Use only what the resume says. Never invent or guess a fact: no employer, date, skill, number, link, place or language level that isn't written in it. When the resume doesn't say something, leave that field as an empty string or an empty list.
2. Copy each experience and project line in the resume's own words. You may only fix broken spacing, join a line split in two, and drop bullet symbols. In each line, wrap at most two key tools, methods or results in **double stars**, using words already in it.
3. Summaries: if the resume has a summary or profile paragraph, copy it word for word as one summary with fromResume true. Then write up to 2 short versions (2 to 3 sentences) for the different kinds of role the resume fits, using only facts in the resume, with fromResume false. Name each in one lowercase word or two joined by a dash, like backend or ward-nurse. Write plainly: no em dashes, no clauses joined by semicolons, and never the words Furthermore, Moreover, Additionally, leverage, utilize, robust, seamless or facilitate.
4. Skills: keep the resume's groups, or make a few clear ones that suit the field (for software: Languages, Frameworks, Cloud and tools; for nursing: Clinical skills, Certificates, Systems) when it lists skills loosely. Keep each skill's name as written.
5. Links: full URLs, adding https:// to a bare domain, with short labels such as GitHub, LinkedIn or Portfolio. Use the links listed after the text too: they were hidden behind words in the file.
6. The headline is the person's role in a few words, as the resume puts it.
7. Profile: write the intro (one or two sentences: the name, the profession, the level) and these sections, with exactly these titles, in short plain lines:
${SUGGESTED_SECTIONS.map((s) => `   - ${s.title}: ${s.hint}`).join("\n")}
   Fill a section only with what the resume says. Leave "${SUGGESTED_SECTIONS[0].title}", "What you want" and "Deal-breakers" empty unless the resume states them.
8. background: their experience in one line of at most 20 words that starts with "a" or "an": "a nurse with four years on surgical wards", "a recent graduate with two internships and no full-time job". Facts from the resume only, no praise.
9. questions: one short question for each thing the app needs that the resume doesn't say, such as the countries the person may work in without a visa, the roles they want, their deal-breakers, or a language's level. At most 8.

The text came out of a file and may be messy: columns run together, page headers repeat. Read it as a whole.`;

export function resumePrompt(source: string, text: string): string {
  return `The resume (${source}):\n\n${text.slice(0, MAX_RESUME_CHARS)}`;
}

const clean = (s: string) => s.trim();
const lines = (l: string[]) => l.map(clean).filter(Boolean);

/** How many lines a new entry shows on the CV: up to 4, so the CV stays on one page. */
const showFor = (n: number) => Math.max(1, Math.min(n, 4));

/** The answer as a CV for the editor. Ids are left for the editor to make; summary names become valid ids. */
export function draftCv(answer: ResumeAnswer): CvForm {
  const cv = answer.cv;
  const links = (l: { label: string; url: string }[]) => l.filter((x) => x.url.trim()).map((x) => ({ label: clean(x.label) || "Link", url: clean(x.url) }));
  const summaries = cv.summaries.filter((s) => s.text.trim()).map((s) => ({ id: slug(s.name || "summary"), text: clean(s.text) }));
  return {
    name: clean(cv.name),
    signAs: "",
    headline: clean(cv.headline),
    contact: { location: clean(cv.contact.location), phone: clean(cv.contact.phone), email: clean(cv.contact.email), links: links(cv.contact.links) },
    summaries: summaries.length ? summaries : [{ id: "main", text: "" }],
    skills: cv.skills.map((g) => ({ label: clean(g.label), items: lines(g.items) })).filter((g) => g.items.length),
    experience: cv.experience.map((e) => ({ id: "", role: clean(e.role), company: clean(e.company), place: clean(e.place), dates: clean(e.dates), show: showFor(lines(e.lines).length), lines: lines(e.lines) })),
    projects: cv.projects.map((p) => ({ id: "", name: clean(p.name), links: links(p.links), show: showFor(lines(p.lines).length), lines: lines(p.lines) })),
    education: cv.education.map((e) => ({ degree: clean(e.degree), school: clean(e.school), dates: clean(e.dates) })),
    languages: lines(cv.languages),
    softSkills: lines(cv.softSkills),
  };
}

/** The names of the summaries the AI wrote itself (not copied from the resume), to mark them for checking. */
export function writtenSummaries(answer: ResumeAnswer): string[] {
  return answer.cv.summaries.filter((s) => !s.fromResume && s.text.trim()).map((s) => slug(s.name || "summary"));
}

/** The answer as a profile for the editor: every usual section, empty where the resume said nothing. */
export function draftProfile(answer: ResumeAnswer): ProfileDoc {
  const given = answer.profile.sections.map((s) => ({ title: clean(s.title), body: clean(s.body) }));
  const usual = SUGGESTED_SECTIONS.map((u) => given.find((g) => g.title.toLowerCase() === u.title.toLowerCase()) ?? { title: u.title, body: "" });
  const extra = given.filter((g) => g.body && !SUGGESTED_SECTIONS.some((u) => u.title.toLowerCase() === g.title.toLowerCase()));
  return { intro: clean(answer.profile.intro), sections: [...usual, ...extra] };
}
