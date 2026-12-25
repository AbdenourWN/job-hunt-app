/**
 * Telling when two titles at the same company are the same job. Some job sites reword titles:
 * "Junior Java Developer" comes back as "Junior Java Developer — Flexible Hours, Growth".
 */
import { PLACE_WORDS } from "./places";
import { titleKey } from "./text";

// Words that describe the offer or the place rather than the job.
const FILLER = new Set([
  "a", "an", "and", "the", "for", "in", "at", "to", "of", "on", "with", "your", "our", "you", "uk", "eu", "h", "f",
  "hybrid", "wfh", "flexible", "hours", "growth", "grow", "career", "path", "progression", "mentored", "mentorship",
  "mentoring", "learn", "build", "opportunity", "startup", "impact", "team", "role", "join", "new", "exciting",
]);

/** A title's meaningful words: "Junior Full-Stack Developer – Abu Dhabi, UAE" → junior, fullstack, developer. */
export function titleWords(title: string): Set<string> {
  const text = titleKey(title).replace(/\bfull stack\b/g, "fullstack").replace(/\bback end\b/g, "backend").replace(/\bfront end\b/g, "frontend");
  return new Set(text.split(" ").filter((w) => w && !FILLER.has(w) && !PLACE_WORDS.has(w)));
}

/**
 * True when two titles (at the same company and country) are the same job: one's words are all in the
 * other (and it has at least two), or 70% of their words are shared. "Junior Python Developer" and
 * "Junior Java Developer" are not.
 */
export function sameJobTitle(a: string, b: string): boolean {
  const x = titleWords(a);
  const y = titleWords(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  const smaller = Math.min(x.size, y.size);
  if (smaller >= 2 && shared === smaller) return true;
  const union = x.size + y.size - shared;
  return union > 0 && shared / union >= 0.7;
}
