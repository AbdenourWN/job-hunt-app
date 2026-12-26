/**
 * What the app knows about you besides your files: your experience in one line, where you live, visas, languages.
 * It is part of what you want (plan.ts), but setup asks for it before your job titles, so until those exist it
 * waits in a setting of its own.
 */
import type { z } from "zod";
import type { AppDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { isCountry } from "@/lib/all-countries";
import { LANGUAGES } from "@/lib/languages";
import { countriesIn } from "@/lib/places";
import { JobPrefs } from "./plan";
import { applyPlan } from "./save";

export const About = JobPrefs.pick({ background: true, home: true, sponsor: true, languages: true, writeIn: true });
export type About = z.output<typeof About>;

/** What you've said about yourself so far. */
export const aboutOf = (db: AppDb): Partial<About> => {
  const { background, home, sponsor, languages, writeIn } = getSetting(db, "jobPrefs") ?? getSetting(db, "aboutDraft") ?? {};
  return { background, home, sponsor, languages, writeIn };
};

/** Saves some of it. Once your job titles are saved it goes with them, and the searches follow. */
export function saveAbout(db: AppDb, change: Partial<About>) {
  const prefs = getSetting(db, "jobPrefs");
  if (prefs) applyPlan(db, { ...prefs, ...change });
  else setSetting(db, "aboutDraft", { ...getSetting(db, "aboutDraft"), ...change });
}

const SOME = /\b([ab][12]|basic|beginner|elementary|intermediate|limited|conversational|school)\b/i;
const WORK = /\b(b2|c[12]|native|fluent|bilingual|mother tongue|professional|advanced|proficient)\b/i;

/** The languages a CV lists ("English (C1)"), with a level: "some" only when it says a low one. You check them. */
export function languagesFrom(lines: string[]): About["languages"] {
  return LANGUAGES.flatMap((name) => {
    const line = lines.find((l) => new RegExp(`\\b${name}\\b`, "i").test(l));
    return line ? [{ name, level: SOME.test(line) && !WORK.test(line) ? ("some" as const) : ("work" as const) }] : [];
  });
}

/** The country a CV's address names, when it names exactly one. */
export function homeFrom(location: string): string | null {
  const found = countriesIn(location);
  return found.length === 1 && isCountry(found[0]) ? found[0] : null;
}
