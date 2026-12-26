import { eq, sql } from "drizzle-orm";
import type { Effort } from "@/ai/models";
import type { BrowserChoice } from "@/apply/browsers";
import type { MailSender } from "@/mail/send";
import type { SetupState } from "@/setup/state";
import type { TourState } from "@/setup/tour";
import { NOT_SAVED } from "@/candidate/words";
import type { Places } from "@/lib/places";
import type { About } from "@/search/about";
import type { JobPrefs } from "@/search/plan";
import { DEFAULT_LOCATION_LISTS, placesOf, type LocationList } from "@/sources/locations";
import { DEFAULT_SEARCHES } from "@/sources/searches";
import type { Searches } from "@/sources/types";
import type { AppDb } from "./client";
import { settings, type CompanySize } from "./schema";

/**
 * The work the app starts by itself, each with its own switch in Settings, Automatic. All are off until you switch
 * one on: then Collect now, Check Gmail, Score, Draft, Research and the other buttons are the only way work starts.
 */
export const AUTO_TASKS = ["collect", "mail", "freshness", "fit", "draft", "research", "opinions"] as const;
export type AutoTask = (typeof AUTO_TASKS)[number];

/**
 * The kinds of AI request, each with its own provider, model and effort (`<task>Model`, `<task>Effort`).
 * The contact search and "What people say" search the web: only Claude can, for now.
 */
export const AI_TASKS = ["fit", "draft", "fill", "gmail", "contact", "message", "company", "opinions", "resume", "search"] as const;
export type AiTask = (typeof AI_TASKS)[number];
export const WEB_SEARCH_TASKS: readonly AiTask[] = ["contact", "opinions"];

/**
 * An AI you added that speaks the OpenAI chat format: OpenRouter, Ollama, LM Studio, Gemini by API key or any
 * other address. Claude Code, Codex and Antigravity are built in: they need no entry. The key stays in this database
 * (data/, which git never uploads) and the screens show only its last 4 characters.
 */
export interface ApiProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string | null;
}

/** How a draft makes its CV: "lines" chooses your CV's own lines, "tailored" writes one from your detailed resume. */
export const CV_MODES = ["lines", "tailored"] as const;
export type CvMode = (typeof CV_MODES)[number];

/** The kind of employer you want, for the company searches and their research. */
export interface CompanyPrefs {
  sizes: CompanySize[];
  likes: string;
  avoid: string;
}

/** How often your data is backed up. */
export const BACKUP_EVERY = ["off", "day", "week", "2weeks", "month"] as const;
export type BackupEvery = (typeof BACKUP_EVERY)[number];

/** Every setting and its default. A setting with no row in the table has its default. */
export const DEFAULTS = {
  /** The most AI usage a day in dollars, counting what has a price: Claude (at API prices), OpenAI by key and OpenRouter. 0 means no cap. */
  dailyCapUsd: 2,
  /** What a collect searches. */
  searches: DEFAULT_SEARCHES as Searches,
  /** Whether collects search LinkedIn, and checks read its postings. Off until you switch it on: LinkedIn's terms don't allow automated reading. */
  linkedInOn: false,
  /** Your location lists: where collects search and where jobs may be. The lists that are on count. */
  locationLists: DEFAULT_LOCATION_LISTS as LocationList[],
  /** Which automatic tasks are on (AUTO_TASKS). A task missing here is off. */
  autoTasks: {} as Partial<Record<AutoTask, boolean>>,
  /** How often the worker collects by itself while the automatic collect is on, in hours, nights too. */
  collectEveryHours: 6,
  /** Which LinkedIn place the next collect starts with, among the places that aren't focus countries, in order. */
  linkedinNext: 0,
  /** LinkedIn pages (10 jobs each) a collect reads for each focus country of your lists, at most. */
  focusPages: 5,
  /** In focus countries, freehire also brings jobs that state no level (most), not only the ones it labels junior. */
  focusUnstated: true,
  /** Sites whose jobs a collect never saves, by name (src/lib/sites.ts): WhatJobs reposts jobs as tracking links. */
  skipSites: ["whatjobs"],
  /** The AIs you added (ApiProvider). */
  aiProviders: [] as ApiProvider[],
  /** Which AI answers each kind of request: "claude", "codex", "antigravity" or an added AI's id. A task missing here uses Claude. */
  taskProviders: {} as Partial<Record<AiTask, string>>,
  /** The model and effort the fit check uses; null effort is Claude's own default. */
  fitModel: "claude-sonnet-4-6",
  fitEffort: "low" as Effort | null,
  /** The model and effort drafts use (low: measured at $0.05 a draft, when medium was $0.13 and wrote no better). */
  draftModel: "claude-sonnet-4-6",
  draftEffort: "low" as Effort | null,
  /** The model and effort that answer an application form's questions your saved answers don't cover. */
  fillModel: "claude-sonnet-4-6",
  fillEffort: "low" as Effort | null,
  /** The model and effort that sort the emails a Gmail check finds about your applications. */
  gmailModel: "claude-sonnet-4-6",
  gmailEffort: "low" as Effort | null,
  /** The model and effort of the contact search (web search): measured at Claude's own effort, about $0.21 a search. */
  contactModel: "claude-sonnet-4-6",
  contactEffort: null as Effort | null,
  /** The model and effort that write the messages to the people found (one request per application, like a draft). */
  messageModel: "claude-sonnet-4-6",
  messageEffort: "low" as Effort | null,
  /** How often the worker checks Gmail by itself while the automatic Gmail check is on, in hours. */
  gmailEveryHours: 3,
  /** Your Gmail connection (read-only), or null. `expired` once Google stops taking it: Reconnect. */
  gmail: null as { refreshToken: string; email: string; connectedAt: string; expired?: boolean } | null,
  /**
   * Where the emails you send come from: your address and an app password for its mail server (SMTP), or null.
   * The password stays in this database (data/, which git never uploads); the screens never show it.
   */
  mailSender: null as MailSender | null,
  /** The most emails the app sends for you in a day, to keep your address in good standing. */
  emailsPerDay: 15,
  /** How a draft makes its CV: your CV's own lines, chosen for the job, or one written for it from your detailed resume. */
  cvMode: "lines" as CvMode,
  /** Scored jobs at or above this score are drafted by themselves after a fit run… */
  draftMinScore: 70,
  /** …best first, until this many drafts were made today. A job you ask to draft yourself is always drafted. */
  draftsPerDay: 5,
  /** The employers you'd like: their sizes (none picked means any), and the sectors to prefer or leave out, in your words. */
  companyPrefs: { sizes: [], likes: "", avoid: "" } as CompanyPrefs,
  /** The most companies one company search adds. */
  companiesPerRun: 25,
  /** The model and effort that shortlist employers from a sponsor register (one request per search). */
  companyModel: "claude-sonnet-4-6",
  companyEffort: "low" as Effort | null,
  /** The model and effort of "What people say" (web search, like the contact search: Claude's own effort). */
  opinionsModel: "claude-sonnet-4-6",
  opinionsEffort: null as Effort | null,
  /** The model and effort that read a resume you import into a draft CV and profile (one request per import). */
  resumeModel: "claude-sonnet-4-6",
  resumeEffort: "low" as Effort | null,
  /** Your setup: the AI that answered, what you confirmed, and when you finished (src/setup/state.ts). Null before the first save. */
  setup: null as SetupState | null,
  /** The model and effort of the search helper, which suggests job titles and levels from your resume (one request each time you ask). */
  searchModel: "claude-sonnet-4-6",
  searchEffort: "low" as Effort | null,
  /** What you look for, as the search helper keeps it: your field, titles, levels and freehire categories. Null before you set it. */
  jobPrefs: null as JobPrefs | null,
  /** What setup knows about you before your job titles are saved (src/search/about.ts). Null once they are. */
  aboutDraft: null as Partial<About> | null,
  /** The guided tour after setup: the stop it's on, and when it finished (src/setup/tour-state.ts). Null for setups finished before it existed. */
  tour: null as TourState | null,
  /** The apply browser: your default browser when it's Chromium-based ("auto"), a browser by name, or a program you point to. */
  applyBrowser: { choice: "auto", path: null } as BrowserChoice,
  /** How often your data is backed up, and where. Null: "Job Hunt App Backup Data" in your Documents. */
  backup: { every: "2weeks", folder: null } as { every: BackupEvery; folder: string | null },
  /** The last backup that worked. */
  lastBackup: null as { at: string; folder: string; path: string; bytes: number } | null,
  /** Whether the desktop version looks for a new version once a day. */
  updateCheck: true as boolean,
  /** When each sponsor register was last read, the date it says it was updated, and how many sponsors it held. */
  registers: {} as Partial<Record<"nl" | "gb", { fetchedAt: string; listedOn: string | null; count: number }>>,
};

export type Settings = typeof DEFAULTS;

export function getSetting<K extends keyof Settings>(db: AppDb, key: K): Settings[K] {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return row ? (row.value as Settings[K]) : DEFAULTS[key];
}

/** True when this automatic task is switched on in Settings. */
export const autoOn = (db: AppDb, task: AutoTask) => getSetting(db, "autoTasks")[task] === true;

/** The places of your location lists that are on, and the country you live in: what the place check keeps. */
export const activePlaces = (db: AppDb): Places => ({ ...placesOf(getSetting(db, "locationLists")), home: (getSetting(db, "jobPrefs") ?? NOT_SAVED).home });

export function setSetting<K extends keyof Settings>(db: AppDb, key: K, value: Settings[K]) {
  const updatedAt = new Date().toISOString();
  // Null is a value here ("not connected", "the model's own effort"): it's stored as JSON, because the column refuses SQL's own.
  const stored = value === null ? sql`'null'` : value;
  db.insert(settings).values({ key, value: stored, updatedAt }).onConflictDoUpdate({ target: settings.key, set: { value: stored, updatedAt } }).run();
}
