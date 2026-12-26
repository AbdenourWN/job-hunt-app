/**
 * The database's tables. drizzle-kit turns changes here into SQL files in drizzle/
 * (npm run db:generate), and npm run dev applies the new ones before the programs start.
 * Times are ISO strings in UTC, like "2026-11-01T09:30:00.000Z".
 */
import type { Cv } from "@/profile/cv";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const now = () => new Date().toISOString();

/** Your choices, one row per setting. Each has a default in settings.ts, so a missing row is never an error. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

export const RUN_STATUSES = ["queued", "running", "done", "failed", "stopped"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** How far a run is, for the screen: "30 of 120, Scoring jobs". */
export interface RunProgress {
  done: number;
  /** Null while the total is not known yet. */
  total: number | null;
  label: string;
}

/**
 * Every piece of long work. The web app adds a queued row; the worker takes the oldest one,
 * does it and writes the result. The screens read progress from here.
 */
export const runs = sqliteTable(
  "runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** What to do: "collect", "check", "fit", "draft"… The worker has one handler per kind. */
    kind: text("kind").notNull(),
    status: text("status", { enum: RUN_STATUSES }).notNull().default("queued"),
    /** Choices for this run, like { best: 5 }. */
    params: text("params", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull()
      .$defaultFn(() => ({})),
    progress: text("progress", { mode: "json" }).$type<RunProgress>(),
    /** Set by the Stop button; the worker stops after the item it is on. */
    stopRequested: integer("stop_requested", { mode: "boolean" }).notNull().default(false),
    /** The result in a sentence, when it ends done or stopped. */
    summary: text("summary"),
    /** What went wrong, when it ends failed. */
    error: text("error"),
    queuedAt: text("queued_at").notNull().$defaultFn(now),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    /** A queued run waiting for your Claude limit or the daily cap: the worker leaves it until then. */
    waitUntil: text("wait_until"),
  },
  (t) => [index("runs_status_id").on(t.status, t.id)],
);

export const JOB_STAGES = ["new", "checked", "scored", "drafted", "dropped"] as const;
/**
 * Where a job is: new (just found) → checked (passed the free checks) → scored (the fit check gave it a
 * score) → drafted (its CV, letter and answers are ready for you), or dropped at any point, with the
 * reason. Later steps add more.
 */
export type JobStage = (typeof JOB_STAGES)[number];

/** Who dropped a job: the free checks, the fit check (a deal-breaker Claude found), you, or the duplicate check (the same job under another title). */
export const DROPPED_BY = ["check", "fit", "you", "duplicate"] as const;
export type DroppedBy = (typeof DROPPED_BY)[number];

/** The fit check's answer for one job. `score` is computed by the app from the three sub-scores. */
export interface FitResult {
  score: number;
  skills: number;
  level: number;
  direction: number;
  reasons: string[];
  gaps: string[];
  dealBreaker: string | null;
  /** The model that answered, and when. */
  model: string;
  at: string;
}

/**
 * Whether a job is still open, as the freshness check last found (src/freshness/). `odds` is the chance, 0 to
 * 100, that it is open and someone is hiring for it; `proof` is set when a source says it closed.
 */
export interface Freshness {
  odds: number;
  proof: string | null;
  /** What it was judged on, in words, for you to see. */
  signals: string[];
  /** Where the status came from: the source's own record, or only the posting's age and text. */
  read: "freehire" | "linkedin" | "posting";
  at: string;
}

export type WorkMode = "remote" | "hybrid" | "onsite";

/** What a source tells beyond the basics. freehire gives most of it; LinkedIn gives seniority and employment type. */
export interface JobDetails {
  summary?: string;
  requirements?: { text: string; priority: string }[];
  /** The language the posting is written in, as a two-letter code. */
  postingLanguage?: string;
  /** Where a remote job can be done from, when the source says ("Fully remote within South Africa only"). */
  remoteNote?: string;
  employmentType?: string;
  category?: string;
  salary?: string;
  /** The company's LinkedIn page name, from linkedin.com/company/{name}: tells two firms with one name apart. */
  companyLinkedIn?: string;
  /** The job site freehire read it from ("jobgether", "whatjobs-nl"): its link may be freehire's redirect, which doesn't show it. */
  site?: string;
}

/** One free check's result: a deal-breaker drops the job; a flag is passed on to Claude and shown to you. */
export interface CheckResult {
  rule: string;
  effect: "drop" | "flag";
  label: string;
  /** The words that triggered it, from the title, the location or the posting. */
  evidence: string | null;
}

/** One row per job. The same job found on two sites is one row, by its key. */
export const jobs = sqliteTable(
  "jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Company, title and country, cleaned (see jobKey in src/lib/text.ts). */
    key: text("key").notNull().unique(),
    /** Where it was first found: a search, or "web" for a link you pasted from another site. */
    source: text("source", { enum: ["freehire", "linkedin", "web"] }).notNull(),
    sourceId: text("source_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    company: text("company").notNull(),
    location: text("location"),
    countries: text("countries", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
    cities: text("cities", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
    workMode: text("work_mode", { enum: ["remote", "hybrid", "onsite"] }),
    seniority: text("seniority"),
    postedAt: text("posted_at"),
    /** The posting text, plain. */
    description: text("description"),
    details: text("details", { mode: "json" }).$type<JobDetails>().notNull().$defaultFn(() => ({})),
    stage: text("stage", { enum: JOB_STAGES }).notNull().default("new"),
    checks: text("checks", { mode: "json" }).$type<CheckResult[]>().notNull().$defaultFn(() => []),
    dropReason: text("drop_reason"),
    droppedBy: text("dropped_by", { enum: DROPPED_BY }),
    fit: text("fit", { mode: "json" }).$type<FitResult>(),
    freshness: text("freshness", { mode: "json" }).$type<Freshness>(),
    /** You restored this job or added it yourself: the free checks and the fit check still report on it, but never drop it. */
    keptByYou: integer("kept_by_you", { mode: "boolean" }).notNull().default(false),
    /** When you said you sent the application yourself. It is not "applied": that waits for a confirmation (a later step). */
    sentAt: text("sent_at"),
    /** Other places the same job was found. */
    alsoAt: text("also_at", { mode: "json" }).$type<{ source: string; url: string }[]>().notNull().$defaultFn(() => []),
    foundByRun: integer("found_by_run").references(() => runs.id, { onDelete: "set null" }),
    firstSeenAt: text("first_seen_at").notNull().$defaultFn(now),
    lastSeenAt: text("last_seen_at").notNull().$defaultFn(now),
    checkedAt: text("checked_at"),
  },
  (t) => [index("jobs_stage").on(t.stage)],
);

/** Postings you deleted from Dropped: only what recognises one, so a collect doesn't bring it back. */
export const deletedJobs = sqliteTable("deleted_jobs", {
  key: text("key").primaryKey(),
  title: text("title").notNull(),
  deletedAt: text("deleted_at").notNull().$defaultFn(now),
});

/** Your saved answers to the questions application forms ask again and again ("When can you start?"). */
export const answers = sqliteTable("answers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  question: text("question").notNull().unique(),
  answer: text("answer").notNull(),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

/** What Claude chose for a job's CV, as the app used it: a summary, the lines of each entry, the skills order. */
export interface CvChoice {
  /** This job's title, for the line under your name (src/draft/headline.ts). Without one, your own headline shows. */
  title?: string;
  summary: string;
  /** Per entry id, the line numbers shown (1 is the first line in cv.json), in your order. */
  lines: Record<string, number[]>;
  /** Per skill group, its skills in the order shown. The groups keep your order. */
  skills: Record<string, string[]>;
}

/** Where a tailored CV's line came from: your resume's words, and why they are used as they are when a rewrite wasn't. */
export interface TailoredLine {
  from: string[];
  why?: string;
}

/** A CV written for one job from your detailed resume (src/draft/tailor.ts), as the draft shows it. */
export interface Tailored {
  cv: Cv;
  /** Per entry id, the source of each of its lines, in the same order. */
  sources: Record<string, TailoredLine[]>;
  /** True when the summary is your resume's own. */
  ownSummary?: boolean;
}

export interface Letter {
  /** The employer as the letter addresses it ("Globex", not the job site's "GLOBEX SPÓŁKA Z O.O."). */
  company: string;
  /** The role as the letter names it, cleaned of a job site's extras. */
  role: string;
  greeting: string;
  paragraphs: string[];
  /** The language it is written in, by its code ("de"); English when missing. */
  lang?: string;
}

/** Something the free checks found in a draft, for you to look at: they report, they don't rewrite. */
export interface DraftFlag {
  check: "writing" | "facts" | "length" | "pages" | "ats" | "choice" | "pdf";
  label: string;
  evidence: string | null;
}

/** The words that back a rewrite, and where the code found them. That they exist is checked; whether they back the sentence is yours to read. */
export interface FixProof {
  quote: string;
  from: "your CV" | "your profile" | "the posting";
}

/** A suggestion the code threw out, and the rule it broke. */
export interface ThrownFix {
  what: string;
  why: string;
}

/** One change suggested for a draft's flags, when you ask for it. Nothing applies by itself: you tick which to use, or decline it. */
export type DraftFix = (
  /** Swap these words in the letter or an answer, to clear these flags (by their labels). Older suggestions have no proof. */
  | { kind: "words"; flags: string[]; before: string; after: string; proof?: FixProof }
  /** Show other lines of this CV entry: `from` go, `to` come in. */
  | { kind: "lines"; flag: string; entry: string; chosen: number[]; from: string[]; to: string[] }
  /** Add a missing term to this skill group, on this job's CV only. `proof` is the text of your CV that shows it. */
  | { kind: "term"; term: string; group: string; proof: string }
  /** A flag that needs no change, and why. Once you agree the flag comes off the draft and `cleared` keeps it, so you can undo that. */
  | { kind: "leave"; flag: string; why: string; cleared?: DraftFlag[] }
  /** A missing term the CV can't honestly show, and why. */
  | { kind: "gap"; term: string; why: string }
) & {
  /** You said no: it stays listed so you can undo that, is never applied and isn't suggested again. */
  declined?: boolean;
};

/** What a Suggest fixes request left on a draft. */
export interface DraftFixes {
  items: DraftFix[];
  /** How many suggestions the code threw out for breaking a rule. */
  rejected: number;
  /** Those suggestions, each with its reason. Older suggestions only have the count. */
  thrown?: ThrownFix[];
  at: string;
}

/** One draft for one job: Claude's choices and words, the files built from them and what the checks found. */
export const drafts = sqliteTable(
  "drafts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    cv: text("cv", { mode: "json" }).$type<CvChoice>().notNull(),
    /** The CV written for this job, when the draft was made in Tailored mode. Null: your CV's own lines. */
    tailored: text("tailored", { mode: "json" }).$type<Tailored>(),
    letter: text("letter", { mode: "json" }).$type<Letter>().notNull(),
    /** Answers to questions this job's form may ask that your saved answers don't cover. */
    answers: text("answers", { mode: "json" }).$type<{ question: string; answer: string }[]>().notNull(),
    /** The terms the posting asks for, the required ones first, as Claude read them; the ATS check looks for them in the CV. */
    keywords: text("keywords", { mode: "json" }).$type<string[]>().notNull(),
    /** The draft's folder inside data/drafts, with the PDFs and their LaTeX. Null when the PDFs could not be built. */
    folder: text("folder"),
    flags: text("flags", { mode: "json" }).$type<DraftFlag[]>().notNull(),
    /** The latest suggestions for its flags, once you asked for them. */
    fixes: text("fixes", { mode: "json" }).$type<DraftFixes>(),
    /** The draft this one was made from by applying fixes. Such a draft doesn't use up the day's allowance. */
    fixedFrom: integer("fixed_from"),
    model: text("model").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("drafts_job").on(t.jobId), index("drafts_created").on(t.createdAt)],
);

/** One field of an application form, and what the form filler did with it. */
export interface FilledField {
  label: string;
  /** text, email, tel, url, number, date, textarea, select, combobox, radio, checkbox, file, password. */
  kind: string;
  required: boolean;
  /** What was typed or chosen; null when left empty. */
  value: string | null;
  /** green: from your files or saved answers. amber: written by Claude or taken from the draft, to read. red: left for you. */
  colour: "green" | "amber" | "red";
  /** Where the value came from, or why it's empty. */
  note: string;
  /** Claude answered a question your saved answers don't cover: the page offers to save the answer. */
  savable?: boolean;
}

/** One page of an application form the app filled in the apply browser, with its field report. */
export const fills = sqliteTable(
  "fills",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    draftId: integer("draft_id").references(() => drafts.id, { onDelete: "set null" }),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    /** The apply browser's tab, to bring it to the front again. */
    targetId: text("target_id"),
    /** The page that was filled. */
    url: text("url").notNull(),
    fields: text("fields", { mode: "json" }).$type<FilledField[]>().notNull(),
    /** Something to know about the page: a sign-in it needs, a CAPTCHA to solve when you submit. */
    note: text("note"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("fills_job").on(t.jobId)],
);

/**
 * Where an application stands after you sent it. "sent" is where every one starts (jobs.sentAt). "applied" is
 * never a move: it is the proof, a confirmation email Gmail found. The others are moves you make.
 */
export const APPLICATION_STAGES = ["sent", "applied", "heard", "interview", "offer", "rejected"] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];
/** The stages you (or a Gmail suggestion you accept) can move an application to. */
export const MOVES = ["heard", "interview", "offer", "rejected"] as const;
export type Move = (typeof MOVES)[number];

/** What an email about an application is, as Claude read it. */
export const MAIL_KINDS = ["confirmation", ...MOVES, "unrelated"] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

/**
 * An email a Gmail check looked at: who sent it, its subject and date, and what it is. Its text is never kept:
 * it goes to Claude once. Kept even when unrelated, so no check asks about it again.
 */
export const emails = sqliteTable(
  "emails",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gmailId: text("gmail_id").notNull().unique(),
    threadId: text("thread_id"),
    /** The application it is about; null when it is about none. */
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "set null" }),
    from: text("from").notNull(),
    subject: text("subject").notNull(),
    receivedAt: text("received_at").notNull(),
    kind: text("kind", { enum: MAIL_KINDS }).notNull(),
    /** The day it names, for an interview. YYYY-MM-DD. */
    day: text("day"),
    /** One line on what it says, by Claude. */
    summary: text("summary"),
    /**
     * pending: a suggested move, waiting for you. accepted or dismissed: by you. none: nothing to decide
     * (a confirmation, which is proof by itself, or an unrelated email).
     */
    status: text("status", { enum: ["pending", "accepted", "dismissed", "none"] }).notNull(),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("emails_job").on(t.jobId)],
);

/** One step of an application after you sent it: a move to a stage, or a note alone, each with a day if you give one. */
export const applicationSteps = sqliteTable(
  "application_steps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    /** The stage it moved to; null for a note alone. */
    stage: text("stage", { enum: MOVES }),
    note: text("note"),
    /** The day it is about, when you give one: the interview's, say. YYYY-MM-DD. */
    day: text("day"),
    /** The email it came from, when you accepted a Gmail suggestion. */
    emailId: integer("email_id").references(() => emails.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("application_steps_job").on(t.jobId)],
);

/** Who a person found for an application is: what Claude says they do. */
export const CONTACT_KINDS = ["recruiter", "hiring manager", "team member"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/**
 * How the app confirmed a person Claude found. page: their name is on the page Claude cited. posting: their name
 * is in the posting. linkedin: Claude saw them on LinkedIn, which the app never opens, so nothing confirmed it.
 * github: a public member of the company's GitHub organisation, as GitHub's own API lists them.
 */
export const CONTACT_CHECKS = ["page", "posting", "linkedin", "github"] as const;
export type ContactCheck = (typeof CONTACT_CHECKS)[number];

/** Where a person's email address came from: Mailmeteor's finder as the app read it, or you, pasting it. */
export const EMAIL_FROM = ["mailmeteor", "you"] as const;

/** What the app wrote for one person, in your voice: you edit it, then send it yourself (LinkedIn) or from the app (email). */
export interface ContactMessages {
  /** The email's subject and text. */
  subject: string;
  email: string;
  /** The LinkedIn connection note: 200 characters at most. */
  note: string;
  /** The LinkedIn message for after they accept your request. */
  followUp: string;
  /** A team member's referral ask, for after they reply; empty or missing for anyone else (and for older messages). */
  referral?: string;
  /** The language they are written in, by its code ("de"); English when missing. */
  lang?: string;
  /** What the free checks found in them, as on drafts. */
  flags: DraftFlag[];
  writtenAt: string;
  /** When you last changed them; null while they are Claude's words. */
  editedAt: string | null;
}

/** Something a contact search found that the checks threw out, and why. */
export interface ThrownContact {
  what: string;
  why: string;
}

/**
 * The last web search for people to write to about an application you sent, or at a company you track: the
 * company's site, the addresses it publishes and what the checks threw out. A new search replaces it, and its
 * people with it. An application's is deleted, with its people, when the application is rejected.
 */
export const contactSearches = sqliteTable(
  "contact_searches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The application it is for; null for a company's search. */
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    /** The company it is for; null for an application's search. */
    companyId: integer("company_id").references(() => companies.id, { onDelete: "cascade" }),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    /** The company's own site, like "acme.com", as Claude found it; null when it found none. */
    website: text("website"),
    /** The site's home page loaded and names the company or links to its LinkedIn page. */
    websiteChecked: integer("website_checked", { mode: "boolean" }).notNull().default(false),
    /** Addresses the company publishes for applicants, each found on the page Claude cited or in the posting. */
    emails: text("emails", { mode: "json" }).$type<{ address: string; sourceUrl: string }[]>().notNull().$defaultFn(() => []),
    thrown: text("thrown", { mode: "json" }).$type<ThrownContact[]>().notNull().$defaultFn(() => []),
    /** Claude's few words on how the search went. */
    notes: text("notes"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("contact_searches_job").on(t.jobId), index("contact_searches_company").on(t.companyId)],
);

/** A person you could write to about an application or at a company, found by a contact search and kept by its checks. */
export const contacts = sqliteTable(
  "contacts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The application they're for; null for a company's people. */
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    /** The company they work at, for a company's people; null for an application's. */
    companyId: integer("company_id").references(() => companies.id, { onDelete: "cascade" }),
    searchId: integer("search_id")
      .notNull()
      .references(() => contactSearches.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Their job, as Claude read it: "Head of Talent Acquisition". */
    role: text("role").notNull(),
    kind: text("kind", { enum: CONTACT_KINDS }).notNull(),
    /** Where Claude found them. */
    sourceUrl: text("source_url").notNull(),
    check: text("check", { enum: CONTACT_CHECKS }).notNull(),
    /** Their LinkedIn profile, when a search result was one: for you to open. */
    linkedinUrl: text("linkedin_url"),
    /** Claude couldn't tell they still work there: its source may be old. */
    mayHaveLeft: integer("may_have_left", { mode: "boolean" }).notNull().default(false),
    /** Why Claude picked them. */
    why: text("why"),
    /** A few words about them from their source (their bio, a talk, a post): never more than it says. */
    about: text("about"),
    /** Their GitHub profile, for a public member of the company's organisation. */
    githubUrl: text("github_url"),
    /** Their email address, once found; null before, and when Mailmeteor found none. */
    email: text("email"),
    /**
     * What Mailmeteor said about it, in its own word lowercased: "valid" (it verified the address) or another
     * (it couldn't). "not found" when it found none; "unverified" for one you pasted without marking it valid.
     * Only "valid" can be emailed.
     */
    emailStatus: text("email_status"),
    emailFrom: text("email_from", { enum: EMAIL_FROM }),
    emailAt: text("email_at"),
    /** The apply browser tab where Mailmeteor waits for you to press Find, until the app reads it. */
    finderTab: text("finder_tab"),
    /** The email and LinkedIn texts written for them; null until "Write messages". */
    messages: text("messages", { mode: "json" }).$type<ContactMessages>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("contacts_job").on(t.jobId), index("contacts_company").on(t.companyId)],
);

/** Every Claude request, whether it worked or not: what for, its tokens, its time and its cost at API prices. */
export const claudeCalls = sqliteTable(
  "claude_calls",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    /** What it was for: "fit", "draft"… */
    purpose: text("purpose").notNull(),
    /** The AI that answered: "claude", "codex", "antigravity" or an added AI's id (Settings, AI). */
    provider: text("provider").notNull().default("claude"),
    /** The model that answered, as the AI reports it ("claude-haiku-5-5"), or the one asked for. */
    model: text("model").notNull(),
    startedAt: text("started_at").notNull(),
    durationMs: integer("duration_ms").notNull(),
    /** Input Claude read fresh. */
    inputTokens: integer("input_tokens").notNull().default(0),
    /** Input Claude read from its cache: repeated input, much cheaper. */
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    /** Input Claude saved to its cache for the next request. */
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** What the request would cost at API prices, as `claude` reports it. The daily cap counts this. */
    costUsd: real("cost_usd").notNull().default(0),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    error: text("error"),
  },
  (t) => [index("claude_calls_started").on(t.startedAt)],
);

/** The countries with a public register of visa sponsors the app reads: the Netherlands (IND) and the UK (Home Office). */
export const REGISTER_COUNTRIES = ["nl", "gb"] as const;
export type RegisterCountry = (typeof REGISTER_COUNTRIES)[number];
export const isRegisterCountry = (code: string): code is RegisterCountry => (REGISTER_COUNTRIES as readonly string[]).includes(code);

/**
 * One employer on a government register of visa sponsors, as last read. A refresh replaces a country's rows
 * whole. `key` is the name cleaned for matching (src/companies/registers.ts).
 */
export const sponsors = sqliteTable(
  "sponsors",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    country: text("country", { enum: REGISTER_COUNTRIES }).notNull(),
    name: text("name").notNull(),
    key: text("key").notNull(),
    /** The Dutch Chamber of Commerce (KvK) number; null in the UK. */
    number: text("number"),
    /** The town, in the UK register; null in the Dutch one. */
    town: text("town"),
  },
  (t) => [index("sponsors_country_key").on(t.country, t.key)],
);

/** Register names a company search already showed Claude: they aren't offered again, whatever it picked. Kept across refreshes. */
export const registerSeen = sqliteTable(
  "register_seen",
  {
    country: text("country", { enum: REGISTER_COUNTRIES }).notNull(),
    key: text("key").notNull(),
    seenAt: text("seen_at").notNull().$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.country, t.key] })],
);

/**
 * Where a company stands: found (just added) → researched → people found → contacted → replied → interview, or
 * put aside as "not now" or "not a fit". You move it; later steps of the feature move it too.
 */
export const COMPANY_STAGES = ["found", "researched", "people", "contacted", "replied", "interview", "later", "no"] as const;
export type CompanyStage = (typeof COMPANY_STAGES)[number];

/**
 * Whether a company sponsors visas, as far as the app knows. register: its name is on the country's register.
 * similar: a longer name that starts with it is ("Globex" and "Globex Engineering B.V."), for you to confirm.
 * likely: its own pages talk of visa sponsorship or relocation (the research found the words).
 */
export const COMPANY_SPONSOR = ["register", "similar", "likely", "unknown"] as const;
export type CompanySponsor = (typeof COMPANY_SPONSOR)[number];

/** Whether a company employs software developers, as the research read it. */
export const DEV_TEAM = ["yes", "likely", "no", "unknown"] as const;
export type DevTeam = (typeof DEV_TEAM)[number];

/** A company's fit for you, like a job's: `score` is computed by the app from the three sub-scores. */
export interface CompanyFit {
  score: number;
  /** Their technology against your skills. */
  stack: number;
  /** How likely they hire at your level. */
  level: number;
  /** Their sector and product against what you want. */
  direction: number;
  reasons: string[];
  gaps: string[];
  model: string;
  at: string;
}

/** An open developer role on a company's job board. */
export interface OpenRole {
  title: string;
  url: string;
  location: string | null;
}

/** What a point people make about a company is about. */
export const OPINION_TOPICS = ["culture", "work-life balance", "juniors and learning", "engineering", "pay", "management", "stability", "hiring process", "visa and relocation", "other"] as const;

/**
 * What people say publicly about working at a company, as Claude saw it in web search results: review sites'
 * ratings and recurring points, each with the result it came from. The app can't open review sites to confirm a
 * quote, so all of it is "seen in search results only": hearsay to weigh, not fact.
 */
export interface CompanyOpinions {
  ratings: { site: string; rating: number; reviews: string | null; url: string }[];
  points: { text: string; tone: "good" | "bad" | "mixed"; topic: (typeof OPINION_TOPICS)[number]; source: string; url: string }[];
  notes: string | null;
  /** Sources the checks threw out (a LinkedIn page, a link that isn't one), and why. */
  thrown: number;
  model: string;
  at: string;
}

/**
 * Where a company came from: your collected jobs, a sponsor register through the AI's shortlist, the AI's own knowledge
 * (a quick search), or a web search. The last two are kept only when the company's home page loads and names it.
 */
export const COMPANY_SOURCES = ["jobs", "register", "ai", "web"] as const;
export type CompanySource = (typeof COMPANY_SOURCES)[number];

/** How big a company is, roughly: a young company under about 100 people, up to about 1,000, or more. */
export const COMPANY_SIZES = ["startup", "mid", "large"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

/** A company you may write to, found by a company search. One row per country (its two-letter code) and name. */
export const companies = sqliteTable(
  "companies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    country: text("country").notNull(),
    name: text("name").notNull(),
    /** The name cleaned (companyKey), to match it with jobs and the register. */
    key: text("key").notNull(),
    source: text("source", { enum: COMPANY_SOURCES }).notNull(),
    stage: text("stage", { enum: COMPANY_STAGES }).notNull().default("found"),
    sponsor: text("sponsor", { enum: COMPANY_SPONSOR }).notNull().default("unknown"),
    /** The register entry it matched: its name as listed, KvK number and town. */
    registerName: text("register_name"),
    registerNumber: text("register_number"),
    town: text("town"),
    /** Why the AI picked it, for one that didn't come from your jobs. */
    why: text("why"),
    /** Its size, as the AI that named or researched it says; null when nothing said. */
    size: text("size", { enum: COMPANY_SIZES }),
    /** Its own site, like "acme.com". `websiteChecked`: its home page names the company, or you gave it. */
    website: text("website"),
    websiteChecked: integer("website_checked", { mode: "boolean" }).notNull().default(false),
    /** What it does, in 2 or 3 sentences, by Claude from its own pages. */
    summary: text("summary"),
    devTeam: text("dev_team", { enum: DEV_TEAM }),
    /** What shows it (or doesn't) employ developers. */
    devEvidence: text("dev_evidence"),
    /** Its job board ("greenhouse:acme"), when its careers page links one the app can read. */
    board: text("board"),
    /** Its open developer roles on that board, 10 at most, and how many it has in all. */
    roles: text("roles", { mode: "json" }).$type<OpenRole[]>(),
    roleCount: integer("role_count"),
    /** The words on its pages that say it sponsors visas or helps you move, and where. */
    sponsorEvidence: text("sponsor_evidence", { mode: "json" }).$type<{ quote: string; url: string }>(),
    fit: text("fit", { mode: "json" }).$type<CompanyFit>(),
    researchedAt: text("researched_at"),
    /** When the app last read its site. Set without `researchedAt`: nothing there says it hires in your field, so no AI was paid. */
    siteReadAt: text("site_read_at"),
    /** What the research couldn't do: no site found, a page that didn't load. */
    researchNote: text("research_note"),
    /** What people say about working there, once you asked. */
    opinions: text("opinions", { mode: "json" }).$type<CompanyOpinions>(),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().$defaultFn(now),
    /** When its stage last changed, or a note was added. */
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [uniqueIndex("companies_country_key").on(t.country, t.key), index("companies_stage").on(t.stage)],
);

/** One step of a company: a move to a stage, or a note alone. */
export const companySteps = sqliteTable(
  "company_steps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    stage: text("stage", { enum: COMPANY_STAGES }),
    note: text("note"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("company_steps_company").on(t.companyId)],
);

/** What a notification is about: its icon and colour on the Notifications page. */
export const NOTIFICATION_KINDS = ["jobs", "fits", "drafts", "mail", "form", "problem", "contacts", "companies", "profile"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Something new for you to look at, written by the worker; the Notifications page lists them. */
export const notifications = sqliteTable(
  "notifications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
    title: text("title").notNull(),
    body: text("body"),
    /** The page to act on it. */
    href: text("href").notNull(),
    /** Set on what must notify only once: a second notification with the same key is left out. */
    key: text("key").unique(),
    createdAt: text("created_at").notNull().$defaultFn(now),
    readAt: text("read_at"),
  },
  (t) => [index("notifications_read").on(t.readAt)],
);

/** What the AI read from a resume you imported: a draft CV and profile, and what the resume doesn't say. See profile/import.ts. */
export interface ResumeDraft {
  cv: Record<string, unknown>;
  profile: { intro: string; sections: { title: string; body: string }[] };
  /** Their experience in one line. Missing in drafts read before 0.10.0. */
  background?: string;
  questions: string[];
}

/**
 * A resume you imported in Settings, Profile: its text (the file itself isn't kept), the run that reads it, and the
 * AI's draft. Nothing reaches your profile or CV until you take parts of the draft and save them in the editors.
 */
export const profileImports = sqliteTable("profile_imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** The file's name, or "Pasted text". */
  source: text("source").notNull(),
  text: text("text").notNull(),
  runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
  draft: text("draft", { mode: "json" }).$type<ResumeDraft>(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/**
 * Every email the app sent for you: one per press of Send in its confirm dialog, never by itself. Kept when the
 * person's card goes (a new search replaces them), so "Emailed on …" and the reply check still know.
 */
export const sentEmails = sqliteTable(
  "sent_emails",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    /** The application or the company it was about, as the person's card was. */
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "cascade" }),
    toName: text("to_name").notNull(),
    /** Lowercased. */
    toAddress: text("to_address").notNull(),
    fromAddress: text("from_address").notNull(),
    subject: text("subject").notNull(),
    /** The text exactly as sent. */
    text: text("text").notNull(),
    /** The file name of the CV sent with it, if any. */
    attachment: text("attachment"),
    /** The Message-ID the mail server took it under. */
    messageId: text("message_id"),
    sentAt: text("sent_at").notNull().$defaultFn(now),
    /** When a Gmail check saw their first reply after it, and that reply. */
    repliedAt: text("replied_at"),
    replyGmailId: text("reply_gmail_id"),
  },
  (t) => [index("sent_emails_to").on(t.toAddress), index("sent_emails_sent").on(t.sentAt)],
);
