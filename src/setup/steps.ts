/**
 * Saving each of the first run's steps, all at once. A step is checked whole before anything is written, so it is
 * either saved or nothing changed, and what's missing comes back as a list the page can point at.
 */
import { aiById, searchesWeb } from "@/ai/ask";
import { claudeModel } from "@/ai/models";
import type { AppDb } from "@/db/client";
import { AI_TASKS, DEFAULTS, getSetting, setSetting, WEB_SEARCH_TASKS } from "@/db/settings";
import { fromForm, type CvForm } from "@/profile/cv-form";
import { editorData } from "@/profile/editor-data";
import { saveDetailedCv, saveProfileAndCv, saveProfileText, type SaveResult } from "@/profile/save";
import { formatProfile, sectionLines, withSectionLines, type ProfileDoc } from "@/profile/sections";
import { About, aboutOf, saveAbout } from "@/search/about";
import { JobPrefs, linkedinKeywordsFor } from "@/search/plan";
import { applyPlan } from "@/search/save";
import { ListPlaces } from "@/sources/list-schema";
import type { ListPlace } from "@/sources/locations";
import { checkSetup } from "./checks";
import type { Problem } from "./problem";
import { saveSetup, setupState } from "./state";

/**
 * Makes this AI answer everything, once it has answered the test. Finding people and reading reviews search the web,
 * which only Claude does here: they stay with Claude unless this AI is Claude. Nothing changes when it's already
 * the one in use, so what you tuned in Settings stays.
 */
export async function chooseAi(db: AppDb, pick: { provider: string; model: string }): Promise<Problem[]> {
  const ai = aiById(db, pick.provider);
  if (!ai) return [{ field: "ai-test", text: "Set up your AI and test it." }];
  const providers = getSetting(db, "taskProviders");
  const same = (providers.fit ?? "claude") === ai.id && getSetting(db, "fitModel") === pick.model;
  const tested = setupState(db).aiTestedFor;
  const answered = tested?.provider === ai.id && tested.model === pick.model;
  if (!answered && !(same && (await checkSetup(db)).ai.ok)) return [{ field: "ai-test", text: `Test ${ai.name} first, so you know it answers.` }];
  saveSetup(db, (s) => ({ ...s, confirmed: { ...s.confirmed, ai: new Date().toISOString() } }));
  if (same) return [];

  const next = { ...providers };
  for (const task of AI_TASKS) {
    if (WEB_SEARCH_TASKS.includes(task) && !searchesWeb(ai)) {
      const now = aiById(db, providers[task] ?? "claude");
      if (now && searchesWeb(now)) continue;
      delete next[task];
      setSetting(db, `${task}Model`, DEFAULTS[`${task}Model`]);
      setSetting(db, `${task}Effort`, DEFAULTS[`${task}Effort`]);
      continue;
    }
    if (ai.kind === "claude") delete next[task];
    else next[task] = ai.id;
    // The app's own efforts were measured on Claude; another AI keeps its default.
    const effort = DEFAULTS[`${task}Effort`];
    const takes = searchesWeb(ai) && (effort === null || claudeModel(pick.model)?.efforts.includes(effort));
    setSetting(db, `${task}Model`, pick.model);
    setSetting(db, `${task}Effort`, takes ? effort : null);
  }
  setSetting(db, "taskProviders", next);
  return [];
}

export interface ResumeStep {
  cv: CvForm;
  profile: ProfileDoc;
  /** Your experience in one line. */
  background: string;
  /** Which CV it goes to: the one drafts use, or your detailed resume. */
  target: "cv" | "detailed";
}

/** Saves your CV, your profile and your one line together, or none of them. Empty profile sections are left out. */
export function saveResume(db: AppDb, step: ResumeStep): SaveResult {
  const background = About.shape.background.safeParse(step.background);
  const issues = background.success ? [] : [{ path: "background", message: step.background.trim().length > 200 ? "Keep it under 200 characters." : "Say your experience in one line." }];
  const doc = { ...step.profile, sections: step.profile.sections.filter((s) => s.body.trim()) };
  const result = step.target === "detailed" ? saveDetailedAndProfile(formatProfile(doc), step.cv, !issues.length) : saveProfileAndCv(formatProfile(doc), fromForm(step.cv), !issues.length);
  if (!result.ok) return { ok: false, issues: [...issues, ...result.issues] };
  if (issues.length) return { ok: false, issues };
  if (aboutOf(db).background !== background.data) saveAbout(db, { background: background.data });
  return result;
}

function saveDetailedAndProfile(profile: string, cv: CvForm, write: boolean): SaveResult {
  const checked = saveProfileText(profile, false);
  if (!checked.ok) return { ok: false, issues: checked.issues.map((i) => ({ ...i, path: "profile" })) };
  const saved = saveDetailedCv(fromForm(cv), write);
  if (saved.ok && write) saveProfileText(profile);
  return saved;
}

export const DEAL_BREAKERS = "Deal-breakers";

/** What you said makes a job a no, one a line. */
export const dealBreakers = (): string[] => sectionLines(editorData().profile, DEAL_BREAKERS);

const ABOUT_MISSING: [keyof About, string, string][] = [
  ["home", "about-home", "Pick the country you live in."],
  ["sponsor", "about-visa", "Say whether you need a work visa."],
  ["languages", "about-languages", "Add at least one language you speak."],
];

/** Saves where you live, visas and languages, and writes your deal-breakers into your profile. */
export function saveAboutYou(db: AppDb, input: unknown, no: string[]): Problem[] {
  const given = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const parsed = About.omit({ background: true }).safeParse(given);
  if (!parsed.success) {
    const wrong = new Set(parsed.error.issues.map((i) => i.path[0]));
    const problems = ABOUT_MISSING.filter(([key]) => wrong.has(key)).map(([, field, text]) => ({ field, text }));
    return problems.length ? problems : [{ field: "", text: "Check your answers." }];
  }
  const lines = [...new Set(no.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean))];
  const profile = editorData().profile;
  if (JSON.stringify(lines) !== JSON.stringify(sectionLines(profile, DEAL_BREAKERS))) {
    const saved = saveProfileText(formatProfile(withSectionLines(profile, DEAL_BREAKERS, lines)));
    if (!saved.ok) return [{ field: "about-no", text: saved.issues[0].message }];
  }
  saveAbout(db, parsed.data);
  return [];
}

export interface JobsStep {
  titles: string[];
  field: string;
  levels: string[];
  categories: string[];
  places: ListPlace[];
  remote: boolean;
}

/** The location list setup edits: the first one that's on, or the first. */
export const setupList = (db: AppDb) => {
  const lists = getSetting(db, "locationLists");
  return lists.find((l) => l.active) ?? lists[0] ?? DEFAULTS.locationLists[0];
};

/** Saves the jobs you want and where, and builds the searches from them. LinkedIn words you wrote yourself stay. */
export function saveJobsYouWant(db: AppDb, step: JobsStep): Problem[] {
  const problems: Problem[] = [];
  const about = About.safeParse(aboutOf(db));
  if (!about.success) return [{ field: "", text: "Finish the steps before this one first." }];
  const prefs = JobPrefs.safeParse({ ...about.data, field: step.field, titles: step.titles, levels: step.levels, categories: step.categories });
  if (!prefs.success) {
    const wrong = new Map(prefs.error.issues.map((i) => [i.path[0], i]));
    if (wrong.has("titles")) problems.push({ field: "jobs-titles", text: step.titles.length > 10 ? `Keep 10 job titles at most: remove ${step.titles.length - 10}.` : step.titles.length ? "Each job title needs 2 to 60 letters." : "Add at least one job title." });
    if (wrong.has("field")) problems.push({ field: "jobs-field", text: "Write your field in a few words." });
    if (!problems.length) problems.push({ field: "", text: "Check your answers." });
  }
  const places = ListPlaces.safeParse(step.places);
  if (!places.success) problems.push({ field: "jobs-places", text: "One of the places isn't one the app knows. Remove it and add it again." });
  else if (!places.data.length && !step.remote) problems.push({ field: "jobs-places", text: "Add a country or a city, or switch on remote jobs." });
  if (problems.length || !prefs.success || !places.success) return problems;

  const list = { ...setupList(db), active: true, places: places.data, remote: step.remote };
  const lists = getSetting(db, "locationLists");
  setSetting(db, "locationLists", lists.some((l) => l.id === list.id) ? lists.map((l) => (l.id === list.id ? list : l)) : [list]);
  const old = getSetting(db, "jobPrefs");
  const words = getSetting(db, "searches").linkedin.keywords;
  const own = !!old && !!words && linkedinKeywordsFor(old) !== words;
  applyPlan(db, prefs.data, own ? undefined : linkedinKeywordsFor(prefs.data));
  const now = new Date().toISOString();
  saveSetup(db, (s) => ({ ...s, confirmed: { ...s.confirmed, search: now, places: now } }));
  return [];
}
