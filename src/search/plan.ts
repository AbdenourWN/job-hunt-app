/**
 * What you want, turned into searches that work: from your job titles, levels and (optional) freehire categories,
 * the LinkedIn keywords and the freehire searches a collect runs. Plain code, so the result always fits each site's
 * rules (freehire takes at most 5 alternatives joined by OR); the AI helper only suggests the titles and levels.
 */
import { z } from "zod";
import { isCountry } from "@/lib/all-countries";
import { LANGUAGE_LEVELS, LANGUAGES } from "@/lib/languages";
import { EUROPE } from "@/lib/places";
import type { Searches } from "@/sources/types";
import { FREEHIRE_CATEGORIES, FREEHIRE_REGIONS, SENIORITIES, type Seniority } from "@/sources/freehire-vocab";

export const MAX_TITLES = 10;

/** Whether you need a visa sponsored to work where you search: everywhere, in some of the countries, or nowhere. */
export const SPONSOR_NEEDS = ["yes", "some", "no"] as const;
export type SponsorNeed = (typeof SPONSOR_NEEDS)[number];

/** What you look for and what the app must know about you: read by the searches, the free checks and every AI request. */
export const JobPrefs = z.object({
  /** Your field, in a few words: "marketing", "nursing", "backend development". */
  field: z.string().trim().min(2, "Write your field in a few words.").max(80),
  titles: z.array(z.string().trim().min(2).max(60)).min(1, "Add at least one job title.").max(MAX_TITLES),
  levels: z.array(z.enum(SENIORITIES)).max(SENIORITIES.length),
  categories: z.array(z.enum(FREEHIRE_CATEGORIES)).max(4),
  /** Your experience in one line, as "a ...": "a nurse with four years on surgical wards". */
  background: z.string().trim().min(3, "Say your experience in one line.").max(200),
  sponsor: z.enum(SPONSOR_NEEDS, "Say whether you need a visa sponsored."),
  /** The country you live in, two letters: remote jobs open there count. */
  home: z.string().refine(isCountry, "Pick the country you live in."),
  /** Jobs that need another language are dropped; one you speak "some" is flagged when a job asks for a high level. */
  languages: z.array(z.object({ name: z.enum(LANGUAGES), level: z.enum(LANGUAGE_LEVELS) })).min(1, "Add at least one language."),
  /** Letters, answers and messages: in the posting's language when you can work in it (also when missing), or always in English. */
  writeIn: z.enum(["posting", "english"]).optional(),
});
export type JobPrefs = z.output<typeof JobPrefs>;

/** What the AI helper gets of a form that isn't finished: anything may be empty. */
export const PrefsDraft = z.object({ field: z.string().max(80), titles: z.array(z.string().max(60)).max(MAX_TITLES), levels: z.array(z.enum(SENIORITIES)), places: z.string().max(1000) }).partial();
export type PrefsDraft = z.output<typeof PrefsDraft>;

/** Words LinkedIn postings use for each level. Mid-level is rarely written, so it adds no words. */
const LEVEL_WORDS: Record<Seniority, string[]> = {
  intern: ["intern", "internship"],
  junior: ["junior", "graduate", '"entry level"', "trainee"],
  middle: [],
  senior: ["senior"],
  lead: ["lead", "head"],
  staff: ["staff"],
  principal: ["principal"],
  c_level: ["director", "chief", "VP"],
};

const quote = (t: string) => `"${t.replace(/"/g, "")}"`;

/**
 * LinkedIn's keywords: any of your titles, and when you chose levels that postings name, one of their words.
 * Choosing mid-level (or no level) leaves the level out, since mid-level postings rarely say it.
 */
export function linkedinKeywordsFor(prefs: Pick<JobPrefs, "titles" | "levels">): string {
  const titles = prefs.titles.map(quote);
  const titleClause = titles.length > 1 ? `(${titles.join(" OR ")})` : titles[0];
  const levels = prefs.levels.includes("middle") ? [] : [...new Set(prefs.levels.flatMap((l) => LEVEL_WORDS[l]))];
  return levels.length ? `(${levels.join(" OR ")}) AND ${titleClause}` : titleClause;
}

/** freehire's regions for remote jobs open to people in these countries, plus the ones open anywhere. */
export function regionsFor(countries: Iterable<string>): string[] {
  const set = new Set<string>(["global", "none"]);
  for (const c of countries) {
    if (c === "gb") set.add("uk");
    else if (EUROPE.includes(c)) set.add("eu");
    else if (["us", "ca"].includes(c)) set.add("north_america");
    else if (["mx", "br", "ar", "cl", "co", "pe", "uy", "ec", "bo", "py", "ve", "cr", "pa", "do", "gt"].includes(c)) set.add("latam");
    else if (["ae", "sa", "qa", "kw", "bh", "om", "eg", "ma", "tn", "dz", "jo", "lb", "il", "tr", "iq", "ly", "ye", "sy", "ps"].includes(c)) set.add("mena");
    else if (["za", "ng", "ke", "gh", "et", "rw", "ug", "tz", "sn", "ci", "cm", "zm", "zw", "mz", "ao", "bw", "na"].includes(c)) set.add("africa");
    else if (["au", "nz", "sg", "jp", "kr", "in", "my", "ph", "id", "th", "vn", "hk", "tw", "cn", "pk", "bd", "lk", "np", "kh"].includes(c)) set.add("apac");
    else if (["ru", "ua", "by", "kz", "uz", "am", "ge", "az"].includes(c)) set.add("cis");
  }
  return FREEHIRE_REGIONS.filter((r) => set.has(r));
}

type FreehireSearch = Searches["freehire"][number];

/**
 * freehire's searches: your titles in groups of at most 5 (title-only matches), your categories if you picked
 * any, each at your levels; and, when you count remote jobs, the same again for remote jobs open where you live.
 */
export function freehireSearchesFor(prefs: Pick<JobPrefs, "titles" | "levels" | "categories">, remote: { on: boolean; countries: Iterable<string> }): FreehireSearch[] {
  const levels: Record<string, string[]> = prefs.levels.length ? { seniority: [...prefs.levels] } : {};
  const levelName = prefs.levels.length ? `, ${prefs.levels.join("/")}` : "";
  const base: FreehireSearch[] = [];
  for (let i = 0; i < prefs.titles.length; i += 5) {
    const group = prefs.titles.slice(i, i + 5);
    base.push({ name: `titles: ${group.join(", ")}${levelName}`.slice(0, 120), params: { q: group.map((t) => `title:${quote(t)}`).join(" OR "), ...levels } });
  }
  if (prefs.categories.length) base.push({ name: `categories: ${prefs.categories.join(", ")}${levelName}`, params: { category: [...prefs.categories], ...levels } });
  if (!remote.on) return base;
  const regions = regionsFor(remote.countries);
  return [...base, ...base.map((s) => ({ name: `remote, ${s.name}`.slice(0, 120), params: { ...s.params, work_mode: "remote", regions } }))];
}

/** Whether keywords a person or an AI wrote can go to LinkedIn: balanced quotes and brackets, not too long. */
export function keywordsProblem(keywords: string): string | null {
  const k = keywords.trim();
  if (!k) return "Write the LinkedIn search.";
  if (k.length > 400) return "Keep the LinkedIn search under 400 characters.";
  if ((k.match(/"/g)?.length ?? 0) % 2) return "A quote mark isn't closed.";
  let depth = 0;
  for (const ch of k) {
    depth += ch === "(" ? 1 : ch === ")" ? -1 : 0;
    if (depth < 0) return "A bracket closes before it opens.";
  }
  return depth ? "A bracket isn't closed." : null;
}
