/**
 * Facts the app finds itself and gives the fit check with each job, so Claude doesn't have to spot them in a
 * trimmed posting: the experience the posting asks for (its own words), whether the employer is on the sponsor
 * register of the Netherlands or the UK, and a stated application deadline. The code finds them; Claude weighs them.
 */
import { candidateOf } from "@/candidate/candidate";
import { mayNeedSponsor } from "@/candidate/words";
import type { AppDb } from "@/db/client";
import type { Job } from "@/db/jobs";
import { registerCountriesOf, registerCounts, sponsorMatch } from "@/db/sponsors";
import { REGISTERS } from "@/companies/registers";
import { postingDeadline } from "@/freshness/deadline";

const NUM = String.raw`(\d{1,2})(?:\s*(?:\+|plus))?(?:\s*(?:-|–|to|bis|tot|a)\s*\d{1,2})?`;
// "4+ years of experience", "1–3 years of software engineering experience", "at least 5 years", "3 Jahre Berufserfahrung"…
const EXPERIENCE = new RegExp(
  [
    // "over"/"more than" only before "experience" (the next pattern): "in just over 5 years our client has grown" is history.
    String.raw`(?:at least|minimum(?: of)?|min\.?)\s+${NUM}\s+years?`,
    String.raw`${NUM}\s+years?['’]?\s+(?:of\s+)?(?:[\w-]+\s+){0,5}?(?:experience|exp\b)`,
    String.raw`\d{1,2}\s*\+\s*(?:years?|yrs)`,
    String.raw`(?:mindestens\s+)?${NUM}\s+jahre?n?\s+(?:[\w-]+\s+){0,3}?(?:berufs)?erfahrung`,
    String.raw`(?:minimaal\s+|minstens\s+)?${NUM}\s+jaar\s+(?:[\w-]+\s+){0,3}?(?:werk)?ervaring`,
    String.raw`${NUM}\s+års?\s+(?:[\w-]+\s+){0,3}?erfarenhet`,
    String.raw`${NUM}\s+años\s+de\s+experiencia`,
  ].join("|"),
  "gi",
);

/** The posting's own words for the experience it asks, up to two phrases with a little context. */
export function experienceAsked(text: string | null): string[] {
  if (!text) return [];
  const found: string[] = [];
  for (const m of text.matchAll(EXPERIENCE)) {
    // "With over 50 years of experience, we…" is the company's history, not what it asks.
    if (Number(/\d+/.exec(m[0])?.[0]) > 15) continue;
    const start = Math.max(0, text.lastIndexOf("\n", m.index) + 1, m.index - 40);
    const end = Math.min(text.length, m.index + m[0].length + 50);
    const phrase = text.slice(start, end).split("\n")[0].replace(/[*_]+/g, "").replace(/\s+/g, " ").trim();
    if (phrase && !found.some((f) => f.includes(m[0].trim()))) found.push(phrase);
    if (found.length >= 2) break;
  }
  return found;
}

/** The facts line for one job, or none. */
export function jobFacts(db: AppDb, job: Job, now = new Date()): string[] {
  const facts: string[] = [];
  const asked = experienceAsked([job.description, ...(job.details.requirements ?? []).map((r) => r.text)].filter(Boolean).join("\n"));
  if (asked.length) facts.push(`Experience asked: ${asked.map((a) => `"${a}"`).join("; ")}`);

  // Whether the employer can sponsor matters only when you may need it.
  const counts = registerCounts(db);
  for (const country of mayNeedSponsor(candidateOf(db)) ? registerCountriesOf(job.countries) : []) {
    if (!counts[country]) continue;
    const match = sponsorMatch(db, country, job.company);
    const register = REGISTERS[country].name;
    if (match?.sponsor === "register") facts.push(`Visa: the employer is on the ${register} (as "${match.name}"), so it can sponsor a work visa in ${REGISTERS[country].country}`);
    else if (match) facts.push(`Visa: a similar name is on the ${register} ("${match.name}"); it may be the employer`);
    else facts.push(`Visa: the employer's name is not on the ${register}; unless it is listed under another name, it can't sponsor a work visa in ${REGISTERS[country].country}`);
  }

  const deadline = postingDeadline(job.description, new Date(job.postedAt ?? job.firstSeenAt));
  if (deadline) facts.push(`Deadline: ${deadline.at.toISOString().slice(0, 10)}${deadline.at < now ? " (passed)" : ""}`);
  return facts;
}
