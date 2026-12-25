/**
 * Who the search is for, in the words the prompts and the free checks use. Everything comes from what you answered
 * under "What you want" (src/search/plan.ts), so the app works for any field, level, country and language.
 */
import { SENIORITIES, type FreehireCategory, type Seniority } from "@/sources/freehire-vocab";
import type { JobPrefs } from "@/search/plan";

export type Candidate = JobPrefs;

/** Nobody in particular: stands in until "What you want" is saved (the app's pages stay closed until then). */
export const NOT_SAVED: Candidate = { field: "", titles: [], levels: [], categories: [], background: "", sponsor: "some", home: "", languages: [{ name: "English", level: "work" }] };

// ---------------------------------------------------------------- software roles

/** A developer role by its title: software, backend, frontend, full-stack, data, platform, mobile, QA engineers and developers. */
export const DEV_TITLE =
  /\b(software|developer|programmer|engineer(ing)? manager|back[- ]?end|front[- ]?end|full[- ]?stack|web|mobile|ios|android|devops|sre|site reliability|platform|data engineer|machine learning|ml|ai engineer|qa|test automation|cloud engineer|security engineer|java|python|typescript|golang|\.net|react|node)\b/i;
const NOT_DEV = /\b(business develop\w*|(property|curriculum|leadership) developer|sales|account (executive|manager)|marketing|recruit\w*|talent|customer success|support agent|hr|finance|legal|mechanical|electrical|civil|field service|process engineer)\b/i;
export const isDevRole = (title: string) => DEV_TITLE.test(title) && !NOT_DEV.test(title);

/** Software work named in a page's text, in the languages of Europe: "web" or "platform" alone say nothing there. */
export const SOFTWARE_TEXT =
  /\b(software|saas|develop(er|ers|ment team)|programm(er|ers|ierer)|(software|data|cloud|platform|devops|security) engineer(s|ing)?|engineering team|back[- ]?end|front[- ]?end|full[- ]?stack|devops|apis?|machine learning|artificial intelligence|entwickler(in|innen)?|ontwikkelaars?|d[ée]veloppeu(r|rs|ses?)|desarrollador(es|as?)?|programadore?s?|sviluppator[ei]|utvecklare|utviklere?|udviklere?|programi[sś]t)/i;

const TECH_FIELD = /\b(software|programming|programmer|(web|app|mobile|game|back[- ]?end|front[- ]?end|full[- ]?stack) develop\w*|back[- ]?end|front[- ]?end|full[- ]?stack|devops|data (engineering|science)|machine learning|ai engineering)\b/i;
const TECH_CATEGORIES: readonly FreehireCategory[] = ["software_engineering", "backend", "frontend", "fullstack", "mobile", "devops", "sre", "data_engineering", "data_science", "ml_ai", "ai_engineering", "qa", "blockchain"];

/** Whether the search is for software work: then the app also reads GitHub, and the prompts name software's own examples. */
export function isTech(c: Candidate): boolean {
  if (TECH_FIELD.test(c.field) || c.categories.some((x) => TECH_CATEGORIES.includes(x))) return true;
  return c.titles.length > 0 && c.titles.filter(isDevRole).length * 2 > c.titles.length;
}

// Last words that say a rank or a kind of post, not the work: "Account Manager" isn't found by "manager" alone.
const GENERIC = new Set(["manager", "assistant", "specialist", "officer", "associate", "consultant", "coordinator", "executive", "lead", "leader", "analyst", "director", "engineer", "advisor", "administrator", "representative", "agent", "supervisor", "technician", "worker", "expert"]);
const wordsOf = (t: string) => t.toLowerCase().match(/[\p{L}\d+#.]+/gu) ?? [];

/** Tells a role in your field by its title: developer roles for software, else one of your titles, or its main word ("Nurse"). */
export function roleMatcher(c: Candidate): (title: string) => boolean {
  if (isTech(c)) return isDevRole;
  const titles = c.titles.map(wordsOf).filter((w) => w.length);
  return (title) => {
    const has = new Set(wordsOf(title));
    return titles.some((words) => {
      const last = words[words.length - 1];
      return words.every((w) => has.has(w)) || (last.length >= 4 && !GENERIC.has(last) && has.has(last));
    });
  };
}

// ---------------------------------------------------------------- words for the prompts

const LEVEL_NAME: Record<Seniority, string> = { intern: "internship", junior: "junior", middle: "mid-level", senior: "senior", lead: "lead", staff: "staff", principal: "principal", c_level: "executive" };
const orList = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} or ${l[l.length - 1]}`);

/** "junior or mid-level", or "" when any level will do. */
export const levelNames = (c: Candidate) => orList(SENIORITIES.filter((s) => c.levels.includes(s)).map((s) => LEVEL_NAME[s]));

/** "hospital nursing", or your titles when you left the field out. */
export const fieldName = (c: Candidate) => c.field.trim() || orList(c.titles.slice(0, 3)) || "their field";

/** "someone looking for junior roles in software development". */
export const seeker = (c: Candidate) => `someone looking for ${[levelNames(c), "roles"].filter(Boolean).join(" ")} in ${fieldName(c)}`;

/** Only entry-level work: internships, junior roles, or both. */
export const isEntry = (c: Candidate) => c.levels.length > 0 && c.levels.every((l) => l === "intern" || l === "junior");

/** Senior work or above is among what you look for. */
export const wantsSenior = (c: Candidate) => c.levels.some((l) => !["intern", "junior", "middle"].includes(l));

export const background = (c: Candidate) => c.background.trim() || "someone with the experience their profile shows";

/** Who leads the work you'd join, for the searches for people. */
export const leaders = (c: Candidate) =>
  isTech(c) ? "the CTO, VP or head of engineering, or an engineering manager" : `the head of the department or team that does ${fieldName(c)}, or the manager such a role reports to`;

/** Who does that work. */
export const peers = (c: Candidate) => (isTech(c) ? "a software engineer or developer" : `someone who does ${fieldName(c)} work`);

/** What to type into a people search for them: "software engineer", or your first title. */
export const peerSearch = (c: Candidate) => (isTech(c) ? "software engineer" : (c.titles[0] ?? fieldName(c)));

/** Whether a job in these countries may need your visa sponsored, as you answered. */
export const mayNeedSponsor = (c: Candidate) => c.sponsor !== "no";
