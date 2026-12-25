/**
 * A CV written for one job from your detailed resume (Tailored mode). Claude picks the lines that matter and rewrites
 * them; the code holds each one to the lines it came from. A rewrite that adds a number, a tool, a name, a result or
 * a bigger role is thrown out and your own words are used. Jobs, companies, dates and education are always yours, as
 * written. What comes out is an ordinary one-page CV, so the PDF, its checks and the fixes work on it like any other.
 */
import { z } from "zod";
import { postingLanguage } from "@/checks/rules";
import type { DraftFlag, Tailored, TailoredLine } from "@/db/schema";
import type { Cv } from "@/profile/cv";
import { sharedFigures } from "./cv";
import { hasTerm, impliedBy, numbersIn, writingFlags } from "./review";

export const TailoredCvAnswer = z.object({
  title: z.string(),
  summary: z.string(),
  entries: z.array(z.object({ id: z.string(), lines: z.array(z.object({ text: z.string(), from: z.array(z.number().int()) })) })),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
});
export type TailoredCvAnswer = z.infer<typeof TailoredCvAnswer>;

const MOST_LINES = { job: 6, project: 4 };
const MAX_LINE_CHARS = 280;
const MAX_SUMMARY_CHARS = 600;
/** Fewer skills than this isn't a choice from your list but a mistake. */
const FEWEST_SKILLS = 3;

const plain = (text: string) => text.replace(/\*\*/g, "");
const squeezed = (text: string) => plain(text).replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- is it true?

const NUMBER_WORDS: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  twenty: "20", thirty: "30", forty: "40", fifty: "50",
};
/** The numbers a text states, in digits or in words. */
const amounts = (text: string) => [...numbersIn(text), ...(text.toLowerCase().match(/\p{L}+/gu) ?? []).flatMap((w) => NUMBER_WORDS[w] ?? [])];

/** Claims that make work sound bigger. Each is fine when the source makes it too. */
const BIGGER: [string, RegExp][] = [
  ["leading others", /\b(led|lead|leads|leading|leadership|headed|directed|manag(e|ed|es|ing|er)|supervis\w+|spearhead\w*|oversaw|overse\w+)\b/i],
  ["mentoring others", /\b(mentor\w*|coach\w*|train(ed|ing) (staff|colleagues|juniors|teams?|new))\b/i],
  ["owning the work", /\b(own(ed|er|ership|s)?|sole|single-handed\w*)\b/i],
  ["being an expert", /\b(expert\w*|master(y|ed)|specialist|extensive|deep (knowledge|experience)|proven|senior|principal)\b/i],
  ["a result", /\b(improv\w+|increas\w+|reduc\w+|cut|cuts|cutting|boost\w*|accelerat\w+|faster|sav(ed|ing|ings)|optimi[sz]\w+|grew|doubled|tripled|halved)\b/i],
  ["production use", /\b(production|live users|enterprise|large-scale|high-traffic|mission-critical)\b/i],
  ["large amounts", /\b(hundreds|thousands|millions?|billions?|dozens|numerous|countless)\b/i],
  ["an award", /\b(award\w*|prize|winner|winning)\b/i],
];

/** The names in a text: tools, companies, acronyms. In German every noun has a capital, so only "FastAPI", "AWS" or "C#" count there. */
function names(text: string, german: boolean): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/[\p{L}\d][\p{L}\d.+#&/'’-]*/gu)) {
    const word = m[0].replace(/['’]s$/, "").replace(/[.\-/&'’]+$/, "");
    if (!/\p{L}/u.test(word)) continue;
    const starts = m.index === 0 || /[.!?:]\s+$/.test(text.slice(0, m.index));
    const marked = /.\p{Lu}/u.test(word) || /[+#\d]/.test(word);
    if (marked || (/^\p{Lu}/u.test(word) && !starts && !german)) out.push(word);
  }
  return out;
}

/** Why this text says more than its source does, or null when everything in it is there. `terms` are the skills and tools to look for by name. */
export function beyondSource(text: string, source: string, terms: string[], german = false): string | null {
  const said = plain(text);
  const own = `${plain(source)}\n${impliedBy(plain(source)).join(", ")}`;
  const known = new Set(amounts(own));
  const number = amounts(said).find((n) => !known.has(n));
  if (number) return `it adds the number ${number}`;
  const term = terms.find((t) => hasTerm(said, t) && !hasTerm(own, t));
  if (term) return `it adds ${term}`;
  const name = names(said, german).find((n) => !hasTerm(own, n) && !n.split(/[-/]/).every((part) => !/\p{Lu}/u.test(part) || hasTerm(own, part)));
  if (name) return `it adds ${name}`;
  const claim = BIGGER.find(([, words]) => words.test(said) && !words.test(own));
  if (claim) return `it claims ${claim[0]}`;
  return null;
}

/** A banned word or dash the rewrite brought in: your own lines keep theirs. */
const badWriting = (text: string, source: string, lang: string) => {
  const had = new Set(writingFlags([plain(source)], lang).map((f) => f.label));
  return writingFlags([plain(text)], lang).find((f) => !had.has(f.label))?.label ?? null;
};

// ---------------------------------------------------------------- the CV

type Entry = Cv["experience"][number] | Cv["projects"][number];

/** One entry's lines: each rewrite that holds, your own line where one doesn't, and never the same line or figure twice. */
function entryLines(entry: Entry, asked: TailoredCvAnswer["entries"][number]["lines"], most: number, check: (text: string, source: string) => string | null): { lines: string[]; sources: TailoredLine[] } {
  const about = "role" in entry ? [entry.role, entry.company, entry.place ?? ""].join("\n") : entry.name;
  const lines: string[] = [];
  const sources: TailoredLine[] = [];
  const used = new Set<number>();
  for (const l of asked) {
    if (lines.length >= most) break;
    const from = [...new Set(l.from)].filter((n) => n >= 1 && n <= entry.lines.length);
    const fresh = from.filter((n) => !used.has(n));
    // No source of its own, or only lines already used: it would repeat them.
    if (!fresh.length) continue;
    const own = from.map((n) => entry.lines[n - 1]);
    const text = l.text.replace(/\s+/g, " ").trim();
    const why = !text ? "it is empty" : text.length > MAX_LINE_CHARS ? "it is too long" : (text.split("**").length - 1) % 2 ? "its bold marks don't match" : check(text, `${about}\n${own.join("\n")}`);
    const next = why ? entry.lines[fresh[0] - 1] : text;
    if (sharedFigures([...lines, next].map(plain)).some((s) => s.lines.includes(lines.length + 1))) continue;
    lines.push(next);
    sources.push({ from: (why ? [fresh[0]] : from).map((n) => entry.lines[n - 1]), ...(why && squeezed(text) !== squeezed(next) ? { why } : {}) });
    (why ? [fresh[0]] : from).forEach((n) => used.add(n));
  }
  return { lines, sources };
}

/** Your skills among the ones asked for, in your groups and your spelling, and what wasn't yours. */
function pickSkills(full: Cv, asked: TailoredCvAnswer["skills"]): { skills: Cv["skills"]; unknown: string[] } {
  const same = (a: string, b: string) => squeezed(a).toLowerCase() === squeezed(b).toLowerCase() || (hasTerm(a, b) && hasTerm(b, a));
  const unknown: string[] = [];
  const taken = new Set<string>();
  const groups = new Map<string, string[]>();
  for (const item of asked.flatMap((g) => g.items)) {
    const group = full.skills.find((g) => g.items.some((i) => same(i, item)));
    const own = group?.items.find((i) => same(i, item));
    if (!group || !own) unknown.push(item);
    else if (!taken.has(own)) {
      taken.add(own);
      groups.set(group.label, [...(groups.get(group.label) ?? []), own]);
    }
  }
  return { skills: [...groups].map(([label, items]) => ({ label, items })), unknown };
}

/** What the page fitting may leave out whole: the projects, never a job. */
export const droppable = (tailored: Tailored | null | undefined) => tailored?.cv.projects.map((p) => p.id);

/** The one-page CV for this job, what each line came from, and a flag for everything the code didn't take. */
export function tailorCv(full: Cv, profile: string, answer: TailoredCvAnswer, keywords: string[]): { tailored: Tailored; flags: DraftFlag[] } {
  const flags: DraftFlag[] = [];
  const flag = (label: string, evidence: string | null) => flags.push({ check: "choice", label, evidence });
  const everything = JSON.stringify([full.headline, full.summaries, full.skills, full.experience, full.projects, full.education, full.languages, full.softSkills]);
  const allLines = [...full.experience, ...full.projects].flatMap((e) => e.lines).join("\n");
  const lang = postingLanguage({ title: "", location: null, countries: [], workMode: null, seniority: null, description: allLines, details: {} }) ?? "en";
  const terms = [...new Set([...full.skills.flatMap((g) => g.items), ...keywords])];
  const check = (text: string, source: string) => beyondSource(text, source, terms, lang === "de") ?? badWriting(text, source, lang);

  const sources: Tailored["sources"] = {};
  const replaced: string[] = [];
  const build = <E extends Entry>(entry: E, most: number): E | null => {
    const asked = answer.entries.find((e) => e.id === entry.id)?.lines ?? [];
    let { lines, sources: from } = entryLines(entry, asked, most, check);
    // A job always stays, with at least its first line: a missing one would look like a gap.
    if (!lines.length && "role" in entry) [lines, from] = [[entry.lines[0]], [{ from: [entry.lines[0]] }]];
    if (!lines.length) return null;
    sources[entry.id] = from;
    replaced.push(...from.flatMap((s) => (s.why ? [s.why] : [])));
    return { ...entry, lines, show: lines.length };
  };
  const experience = full.experience.map((e) => build(e, MOST_LINES.job)!);
  const asked = answer.entries.map((e) => e.id);
  const projects = full.projects
    .filter((p) => asked.includes(p.id))
    .sort((a, b) => asked.indexOf(a.id) - asked.indexOf(b.id))
    .flatMap((p) => build(p, MOST_LINES.project) ?? []);
  if (replaced.length) flag(`Your own words are used in ${replaced.length} place${replaced.length === 1 ? "" : "s"} where a rewrite said more than your resume`, replaced.join("; "));

  const summary = answer.summary.replace(/\s+/g, " ").trim();
  const wrong = !summary ? "it is empty" : summary.length > MAX_SUMMARY_CHARS ? "it is too long" : check(summary, `${everything}\n${profile}`);
  if (wrong) flag(`Your own summary is used: ${wrong}`, summary || null);

  const { skills, unknown } = pickSkills(full, answer.skills);
  if (unknown.length) flag("Skills your resume doesn't list were left out", unknown.join(", "));
  const enough = skills.flatMap((g) => g.items).length >= Math.min(FEWEST_SKILLS, full.skills.flatMap((g) => g.items).length);
  if (!enough) flag("All your skills are shown: too few were picked", null);

  const cv: Cv = { ...full, summaries: { tailored: wrong ? Object.values(full.summaries)[0] : summary }, skills: enough ? skills : full.skills, experience, projects };
  return { tailored: { cv, sources, ...(wrong ? { ownSummary: true } : {}) }, flags };
}
