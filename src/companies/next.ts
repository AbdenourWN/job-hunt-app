/**
 * "Write to these next": what to do next at a company, and how much it is worth doing now. No AI: it reads what the app
 * already knows, so the list is free and changes as soon as you act.
 */
import type { Company } from "@/db/companies";
import type { CompanySize } from "@/db/schema";

export const NEXT_STEPS = ["reply", "follow-up", "send", "email", "message", "linkedin", "people", "research"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

/** Someone found at a company, as far as the next step cares. */
export interface PersonState {
  name: string;
  /** Their address is verified. */
  canEmail: boolean;
  /** Their messages are written. */
  written: boolean;
}

export interface NextUp {
  company: Company;
  step: NextStep;
  /** Who the step is about, when it is about someone. */
  person: string | null;
  rank: number;
}

/** Days without an answer before a follow-up is due. */
export const FOLLOW_UP_DAYS = 7;
/** Companies that fit you less than this aren't suggested. */
const LOWEST_FIT = 50;

/**
 * The next step at a company, or null when there is none: put aside, in interviews, not in your field, waiting for an
 * answer, or a site that showed no sign of your field. `people` is null before a search for them.
 */
export function nextStep(c: Company, people: PersonState[] | null, now = new Date()): { step: NextStep; person: string | null } | null {
  const step = (s: NextStep, person: string | null = null) => ({ step: s, person });
  if (c.stage === "no" || c.stage === "later" || c.stage === "interview") return null;
  if (c.stage === "replied") return step("reply");
  if (c.stage === "contacted") return now.getTime() - new Date(c.updatedAt).getTime() >= FOLLOW_UP_DAYS * 86_400_000 ? step("follow-up") : null;
  if (c.devTeam === "no") return null;
  if (!c.researchedAt && !people?.length) return c.siteReadAt ? null : step("research");
  if (!people) return step("people");
  if (!people.length) return step("linkedin");
  const ready = people.find((p) => p.written && p.canEmail);
  if (ready) return step("send", ready.name);
  const written = people.find((p) => p.written);
  return written ? step("email", written.name) : step("message", people[0].name);
}

/**
 * How much a step is worth now: the company's fit (before research, its best job's score less 10), a little more for
 * open roles, a visa sponsor when you may need one, and work already begun; less for a size you didn't pick. Null when
 * the fit is too low to suggest.
 */
export function rankOf(c: Company, step: NextStep, about: { bestJob: number | null; visa: boolean; sizes: CompanySize[] }): number | null {
  const fit = c.fit?.score ?? (about.bestJob !== null ? about.bestJob - 10 : LOWEST_FIT);
  const begun = step === "reply" || step === "follow-up";
  if (fit < LOWEST_FIT && !begun) return null;
  let rank = fit;
  if (c.roleCount) rank += 5;
  if (about.visa) rank += c.sponsor === "register" ? 5 : c.sponsor === "likely" ? 3 : 0;
  if (c.size && about.sizes.length && !about.sizes.includes(c.size)) rank -= 15;
  if (step === "send" || step === "email" || step === "message") rank += 10;
  // Someone is waiting for you, or may have missed you: before any new company, whatever its fit.
  if (step === "follow-up") rank += 200;
  if (step === "reply") rank += 400;
  return rank;
}
