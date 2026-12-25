/**
 * The free checks on a draft, run by code after Claude answers: they flag what you should look at and
 * change nothing (a rewrite would cost another request). The writing rules come from your human-writing
 * skill (Parts 1 and 2), the same list the drafting instructions give Claude.
 */
import type { DraftFlag, Letter } from "@/db/schema";
import type { Cv } from "@/profile/cv";

/** Words and phrases the letter and answers must not use. */
export const BANNED_WORDS = [
  "leverage",
  "utilize",
  "facilitate",
  "delve",
  "dive into",
  "explore",
  "robust",
  "comprehensive",
  "seamless",
  "cutting-edge",
  "plays a crucial role",
  "pivotal",
  "cornerstone",
  "a wide range of",
  "a variety of",
  "in the context of",
  "it is worth noting",
  "in order to",
  "notably",
  "essentially",
  "significantly",
  "holistic",
  "streamline",
  "ecosystem",
  "paradigm",
  "landscape",
  "journey",
  "harness",
  "empower",
];

/** Words a sentence must not start with. */
export const BANNED_OPENERS = ["Furthermore", "Moreover", "Additionally", "In addition", "In today's"];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// "leverage" also catches leverages, leveraged and leveraging; "empower" catches empowers and empowering.
function wordPattern(word: string): RegExp {
  const w = escape(word).replace(/-/g, "[- ]");
  const forms = /^[a-z]+e$/.test(word) ? `${w.slice(0, -1)}(e|es|ed|ing)` : `${w}(s|es|ed|ing)?`;
  return new RegExp(`\\b${forms}\\b`, "i");
}
const PUNCTUATION: [RegExp, string][] = [
  [/—|\s–\s|\s-\s/, "A dash between clauses"],
  [/;/, "A semicolon"],
  [/\.\.\.|…/, "An ellipsis"],
];

/** The sentence around a match, as evidence. */
function around(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf(". ", index) + 2, 0);
  const end = text.indexOf(". ", index);
  return text.slice(start === 1 ? 0 : start, end < 0 ? undefined : end + 1).trim();
}

/** Banned words, banned sentence openers and banned punctuation in these texts. The words are English: in another language only the punctuation counts. */
export function writingFlags(texts: string[], lang = "en"): DraftFlag[] {
  const flags: DraftFlag[] = [];
  for (const text of texts) {
    for (const word of lang === "en" ? BANNED_WORDS : []) {
      const m = wordPattern(word).exec(text);
      if (m) flags.push({ check: "writing", label: `Banned word: "${m[0]}"`, evidence: around(text, m.index) });
    }
    for (const opener of lang === "en" ? BANNED_OPENERS : []) {
      const m = new RegExp(`(^|[.!?]\\s+)(${escape(opener)})\\b`).exec(text);
      if (m) flags.push({ check: "writing", label: `A sentence starts with "${opener}"`, evidence: around(text, m.index + m[1].length) });
    }
    for (const [pattern, label] of PUNCTUATION) {
      const m = pattern.exec(text);
      if (m) flags.push({ check: "writing", label, evidence: around(text, m.index) });
    }
  }
  return flags;
}

// "3,5" in a German text is the CV's "3.5".
const sameNumber = (n: string) => n.replace(/,/g, ".");
export const numbersIn = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map(sameNumber);

/**
 * Every number in these texts must appear in your profile, your CV or the posting: one that appears
 * nowhere ("cut costs by 40%") was made up.
 */
export function factFlags(texts: string[], sources: string): DraftFlag[] {
  const known = new Set(numbersIn(sources));
  const flags: DraftFlag[] = [];
  for (const text of texts) {
    for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
      if (known.has(sameNumber(m[0]))) continue;
      known.add(sameNumber(m[0])); // once per number
      flags.push({ check: "facts", label: `"${m[0]}" is not in your profile, your CV or the posting`, evidence: around(text, m.index) });
    }
  }
  return flags;
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

const letterWords = (letter: Letter) => words(letter.paragraphs.join(" "));

/** How far the letter is from 250 to 330 words, for a request that fixes its length. */
export function lengthGoal(letter: Letter): string {
  const n = letterWords(letter);
  return `The letter has ${n} words: ${n < 250 ? `add ${250 - n} to ${330 - n}` : `cut ${n - 330} to ${n - 250}`} in all.`;
}

/** The letter's length, when it is far from 250 to 330 words. */
export function lengthFlag(letter: Letter): DraftFlag | null {
  const n = letterWords(letter);
  return n < 220 || n > 360 ? { check: "length", label: `The letter has ${n} words (the aim is 250 to 330)`, evidence: null } : null;
}

/** Other names a term goes by. */
const ALIASES: Record<string, string[]> = {
  PostgreSQL: ["Postgres"],
  Kubernetes: ["K8s"],
  "RESTful APIs": ["REST APIs"],
  "RESTful API": ["REST APIs"],
  OOP: ["Object-oriented programming"],
  "Object-oriented programming": ["OOP"],
};

/**
 * True when the text names this term (or an alias), as a word of its own: "Java" is not in "JavaScript"
 * and "Go" is not in "Google". Case, spaces and hyphens don't matter, nor a ".js" ending ("Node.js" =
 * "NodeJS"), a plural ("WebSocket" = "WebSockets", "LLM" = "LLMs") or a note in brackets ("JavaScript (ES6+)").
 */
export function hasTerm(text: string, term: string): boolean {
  return [term, ...(ALIASES[term] ?? [])].some((name) => {
    let t = name.replace(/\s*\([^)]*\)/g, "").trim();
    if (!t) return true;
    const js = t.length > 4 && /\.?js$/i.test(t);
    if (js) t = t.replace(/\.?js$/i, "");
    const plural = t.length > 3 && /[A-Za-z]s$/.test(t); // "APIs" and "LLMs", not "AWS"
    if (plural) t = t.slice(0, -1);
    let pattern = t.toLowerCase().split(/[\s-]+/).map(escape).join("[\\s-]*");
    if (js) pattern += "(\\.?js)?";
    else if (plural || (t.length > 3 && /[a-z]$/i.test(t))) pattern += "(e?s)?";
    else if (/^[A-Z]{2,}$/.test(t)) pattern += "s?"; // "API" is in "REST APIs"
    return new RegExp(`(^|[^a-z0-9])${pattern}($|[^a-z0-9])`, "i").test(text);
  });
}

// What a line naming the first term also shows you used: a framework's language and runtime, what a tool is for.
const IMPLIES: [string, string[]][] = [
  ["FastAPI", ["Python"]],
  ["LangChain", ["Python", "LLM Integration"]],
  ["LangGraph", ["Python", "LLM Integration", "AI Agents", "Agent Orchestration"]],
  ["system architecture", ["System Design"]],
  ["NestJS", ["TypeScript", "JavaScript", "Node.js"]],
  ["Next.js", ["React", "TypeScript", "JavaScript"]],
  ["Express.js", ["Node.js", "JavaScript"]],
  ["MERN", ["MongoDB", "Express.js", "React", "Node.js", "JavaScript"]],
  ["Spring Boot", ["Java"]],
];

/** What a text naming one thing also shows: "FastAPI" shows Python. */
export const impliedBy = (text: string) => IMPLIES.filter(([term]) => hasTerm(text, term)).flatMap(([, also]) => also);

/** The skills on your CV that none of your job or project lines show you used. */
export function unshownSkills(cv: Cv): string[] {
  let used = [...cv.experience, ...cv.projects].flatMap((e) => e.lines).join("\n");
  used += `\n${impliedBy(used).join(", ")}`;
  return [...new Set(cv.skills.flatMap((g) => g.items))].filter((skill) => !hasTerm(used, skill));
}

/**
 * Skills from your CV that the letter or answers name but none of your job or project lines show you
 * used, such as "PostgreSQL" in "my projects cover the NestJS, MongoDB, PostgreSQL stack": a claim to check.
 */
export function skillClaimFlags(texts: string[], cv: Cv): DraftFlag[] {
  const flags: DraftFlag[] = [];
  for (const skill of unshownSkills(cv)) {
    const text = texts.find((t) => hasTerm(t, skill));
    if (!text) continue;
    const at = sentenceAround(text, skill);
    flags.push({ check: "facts", label: `"${skill}" is named, but none of your job or project lines show you used it`, evidence: at });
  }
  return flags;
}

/** The sentence of the text that names this term. */
function sentenceAround(text: string, term: string): string {
  return text.split(/(?<=[.!?])\s+/).find((s) => hasTerm(s, term)) ?? text;
}

/**
 * How a tracking system reads the CV's PDF: your name and email must come out as text, and the
 * posting's terms the CV lacks are listed (true gaps: the CV only shows what you have).
 */
export function atsFlags(pdfText: string, cv: Cv, keywords: string[]): DraftFlag[] {
  const flags: DraftFlag[] = [];
  if (!hasTerm(pdfText, cv.name)) flags.push({ check: "ats", label: "Your name doesn't read back from the CV's PDF", evidence: null });
  if (!pdfText.toLowerCase().includes(cv.contact.email.toLowerCase())) flags.push({ check: "ats", label: "Your email doesn't read back from the CV's PDF", evidence: null });
  const missing = keywords.filter((k) => !hasTerm(pdfText, k));
  if (missing.length) {
    flags.push({ check: "ats", label: `The CV doesn't mention ${missing.length} of the ${keywords.length} terms the posting asks for`, evidence: missing.join(", ") });
  }
  return flags;
}
