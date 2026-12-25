/**
 * The short card Claude reads for one job in the fit check: the basics, what the free checks flagged,
 * and the content. freehire's summary and requirements list are used when there are enough of them
 * (about 140 tokens); otherwise the posting text, trimmed to the parts that say what the job needs.
 * Trimming can't hide a deal-breaker: the free checks read the full text first.
 */
import { sentences } from "@/checks/rules";
import type { Job } from "@/db/jobs";

/** At most this much posting text per card: about 375 tokens. */
export const MAX_POSTING_CHARS = 1500;

// Headings of parts that don't say what the job needs.
const SKIP_HEADING =
  /\b(benefits?|perks|what we offer|we offer|why (join|work)|about (us|the company|our company)|who we are|our (culture|values|story|mission)|life at|equal opportunit\w*|diversity|inclusion|how to apply|application process|recruitment process|hiring process|interview process|compensation|salary and benefits|privacy|disclaimer|data protection)\b/i;
// Headings of parts that do.
const KEEP_HEADING =
  /\b(responsibilit\w*|requirements?|qualifications?|what you('ll| will)|you will|your (role|tasks|profile|skills)|the role|about the (role|job|position)|skills|experience|must[- ]haves?|nice[- ]to[- ]haves?|tech(nology)? stack|stack|who you are|about you|what we('re| are) looking for|what we look for|what you bring|tasks)\b/i;
const EQUAL_OPPORTUNITY = /\b(equal opportunit\w*|without regard to|regardless of|we celebrate diversity|reasonable accommodations?)\b/i;

const isHeading = (line: string) => line.length < 80 && !/[.!?]$/.test(line);

/** The posting's lines that say what the job needs, up to `max` characters. */
export function trimPosting(text: string, max = MAX_POSTING_CHARS): string {
  const kept: string[] = [];
  let skipping = false;
  for (const line of sentences(text)) {
    if (isHeading(line) && SKIP_HEADING.test(line)) {
      skipping = true;
      continue;
    }
    if (isHeading(line) && KEEP_HEADING.test(line)) skipping = false;
    if (skipping || EQUAL_OPPORTUNITY.test(line)) continue;
    kept.push(line);
  }
  let out = "";
  for (const line of kept) {
    if (out.length + line.length + 1 > max) break;
    out += `${line}\n`;
  }
  return out.trim();
}

const WORK_MODE = { remote: "remote", hybrid: "hybrid", onsite: "on-site" } as const;

/** One job's card, numbered `n` inside its request, with the facts the app found for it. */
export function jobCard(job: Job, n: number, facts: string[] = []): string {
  const place = [job.location ?? "place not given", job.workMode ? WORK_MODE[job.workMode] : null].filter(Boolean).join(", ");
  const lines = [`[${n}] ${job.title} at ${job.company}`, `Place: ${place}${job.details.salary ? ` · Salary: ${job.details.salary}` : ""}`];
  const flags = job.checks.filter((c) => c.effect === "flag").map((c) => (c.evidence && c.rule !== "sponsorship" ? `${c.label} ("${c.evidence}")` : c.label));
  if (flags.length) lines.push(`Flags: ${flags.join("; ")}`);
  if (facts.length) lines.push(`Facts: ${facts.join(" · ")}`);

  const required = (job.details.requirements ?? []).filter((r) => r.priority === "required").map((r) => r.text);
  const preferred = (job.details.requirements ?? []).filter((r) => r.priority !== "required").map((r) => r.text);
  if (job.details.summary) lines.push(`Summary: ${job.details.summary}`);
  if (required.length + preferred.length >= 3) {
    if (required.length) lines.push(`Required: ${required.join("; ")}`);
    if (preferred.length) lines.push(`Preferred: ${preferred.join("; ")}`);
  } else if (job.description) {
    lines.push(`Posting:\n${trimPosting(job.description)}`);
  }
  return lines.join("\n");
}
