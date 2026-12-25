/** The drafts and saved answers tables' rules. */
import { and, asc, desc, eq, gte, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { startOfDay } from "@/claude/limits";
import { isLinkedIn } from "@/lib/text";
import { focusCountries } from "@/sources/locations";
import type { AppDb } from "./client";
import type { Fill } from "./fills";
import type { Job } from "./jobs";
import { DRAFT_MIN_ODDS } from "./freshness";
import { activeFix } from "./runs";
import { answers, drafts, jobs, runs, type DraftFixes } from "./schema";
import { getSetting } from "./settings";

export type Draft = typeof drafts.$inferSelect;

const score = sql<number>`json_extract(${jobs.fit}, '$.score')`;
/** The open odds the freshness check gave, 100 before its first look. */
const odds = sql<number>`coalesce(json_extract(${jobs.freshness}, '$.odds'), 100)`;

/** The order that puts your focus countries first, the ones starred in your location lists. Nothing when no list has one. */
function focusFirst(db: AppDb): SQL[] {
  const codes = focusCountries(getSetting(db, "locationLists"));
  return codes.length ? [desc(sql`exists (select 1 from json_each(${jobs.countries}) where ${inArray(sql`value`, codes)})`)] : [];
}

/**
 * Scored jobs at or above the score: the ones a draft run makes drafts for by itself. Your focus countries come
 * first, so the day's allowance goes to them, and inside each group the best score times the chance the job is
 * still open (src/freshness/). A focus job below the score is still left out, and so is a job that is probably
 * closed (odds under DRAFT_MIN_ODDS): a draft for it would be paid for nothing.
 */
export function jobsToDraft(db: AppDb, minScore: number): Job[] {
  return db
    .select()
    .from(jobs)
    .where(and(eq(jobs.stage, "scored"), gte(score, minScore), isNull(jobs.sentAt), gte(odds, DRAFT_MIN_ODDS)))
    .orderBy(...focusFirst(db), desc(sql`${score} * ${odds}`), desc(score), asc(jobs.id))
    .all();
}

/**
 * These jobs, unless dropped: the ones you asked to draft yourself. Best score first (unscored last), so when the
 * cap or your Claude limit stops a long run, the best are drafted already.
 */
export function jobsById(db: AppDb, ids: number[]): Job[] {
  if (!ids.length) return [];
  return db
    .select()
    .from(jobs)
    .where(and(inArray(jobs.id, ids), ne(jobs.stage, "dropped")))
    .orderBy(sql`${score} is null`, desc(score), asc(jobs.id))
    .all();
}

/**
 * How many drafts the app made by itself since local midnight: the ones the daily allowance counts. Drafts
 * you asked for (a run with jobIds: "Draft this", a pasted link) and fixed drafts don't use it up.
 */
export function draftsToday(db: AppDb, now = new Date()): number {
  return db
    .select({ n: sql<number>`count(*)` })
    .from(drafts)
    .leftJoin(runs, eq(drafts.runId, runs.id))
    .where(and(gte(drafts.createdAt, startOfDay(now).toISOString()), isNull(drafts.fixedFrom), sql`json_extract(${runs.params}, '$.jobIds') is null`))
    .get()!.n;
}

/** The jobs this run already drafted: a run that waited for your limit doesn't draft them again. */
export function draftedByRun(db: AppDb, runId: number): Set<number> {
  return new Set(db.select({ jobId: drafts.jobId }).from(drafts).where(eq(drafts.runId, runId)).all().map((d) => d.jobId));
}

/** Saves a draft and moves its job to "drafted", unless you dropped the job while it was being drafted: it stays dropped. */
export function saveDraft(db: AppDb, draft: typeof drafts.$inferInsert): number {
  return db.transaction((tx) => {
    const id = tx.insert(drafts).values(draft).returning({ id: drafts.id }).get().id;
    tx.update(jobs).set({ stage: "drafted" }).where(and(eq(jobs.id, draft.jobId), ne(jobs.stage, "dropped"))).run();
    return id;
  });
}

/** Keeps the latest suggestions for a draft's flags. Nothing else about the draft changes. */
export function saveFixes(db: AppDb, id: number, fixes: DraftFixes) {
  db.update(drafts).set({ fixes }).where(eq(drafts.id, id)).run();
}

/** Declines a suggestion, or takes that back. It stays in the list, so every other suggestion keeps its place. */
export function setFixDeclined(db: AppDb, draft: Draft, index: number, declined: boolean) {
  if (!draft.fixes?.items[index]) return;
  saveFixes(db, draft.id, { ...draft.fixes, items: draft.fixes.items.map((f, i) => (i === index ? { ...f, declined } : f)) });
}

/** Takes a flag Claude said needs no change off the draft, or puts it back. The suggestion keeps the flag, and its place in the list. */
export function setFlagCleared(db: AppDb, draft: Draft, index: number, cleared: boolean) {
  const fix = draft.fixes?.items[index];
  if (fix?.kind !== "leave" || !!fix.cleared === cleared) return;
  const taken = draft.flags.filter((f) => f.label === fix.flag);
  const flags = cleared ? draft.flags.filter((f) => f.label !== fix.flag) : [...draft.flags, ...(fix.cleared ?? [])];
  const items = draft.fixes!.items.map((f, i) => (i === index ? { ...fix, cleared: cleared ? taken : undefined } : f));
  db.update(drafts).set({ flags, fixes: { ...draft.fixes!, items } }).where(eq(drafts.id, draft.id)).run();
}

/** True when fixes can be asked for or applied: the job's latest draft, not sent, not dropped, and no fix under way. */
export function canFix(db: AppDb, draft: Draft, job: Job): boolean {
  return !job.sentAt && job.stage !== "dropped" && latestDraft(db, job.id)?.id === draft.id && !activeFix(db, draft.id);
}

/** A drafted job with its latest draft, for Review. */
export interface ReviewItem {
  job: Job;
  draft: Draft;
}

/** The drafted jobs: to review (best first) and the ones you said you sent (newest first). */
export function reviewItems(db: AppDb): { toReview: ReviewItem[]; sent: ReviewItem[] } {
  const items = db
    .select()
    .from(jobs)
    .where(eq(jobs.stage, "drafted"))
    .orderBy(desc(score), asc(jobs.id))
    .all()
    .flatMap((job) => {
      const draft = latestDraft(db, job.id);
      return draft ? [{ job, draft }] : [];
    });
  return {
    toReview: items.filter((i) => !i.job.sentAt),
    sent: items.filter((i) => i.job.sentAt).sort((a, b) => b.job.sentAt!.localeCompare(a.job.sentAt!)),
  };
}

/**
 * How a draft's form stands, for Review's filter: not filled yet ("linkedin" when you must first reach the company's
 * form from LinkedIn), left with something for you, or all filled.
 */
export type FormState = "linkedin" | "none" | "left" | "filled";

export function formState(linkedIn: boolean, fill: Fill | undefined): FormState {
  // A page with no fields on LinkedIn is the posting itself: the company's form is still to come.
  if (linkedIn && !fill?.fields.length) return "linkedin";
  if (!fill) return "none";
  return fill.fields.length && fill.fields.every((f) => f.colour !== "red") ? "filled" : "left";
}

/** Review's filters, from its address (?q=&country=&flags=&form=). The form's state counts only for drafts not sent yet. */
export interface ReviewFilters {
  /** Words in the title or the company. */
  q?: string;
  country?: string;
  flags?: "some" | "none";
  form?: FormState;
}

export function filterReview(items: ReviewItem[], { q, country, flags, form }: ReviewFilters, fills: Map<number, Fill>): ReviewItem[] {
  const words = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(({ job, draft }) => {
    const text = `${job.title} ${job.company} ${draft.letter.company}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) return false;
    if (country && !job.countries.includes(country)) return false;
    if (flags && (flags === "some") !== draft.flags.length > 0) return false;
    return !form || job.sentAt !== null || formState(isLinkedIn(job.url), fills.get(job.id)) === form;
  });
}

/** A job's drafts, newest first. */
export function draftsOf(db: AppDb, jobId: number): Draft[] {
  return db.select().from(drafts).where(eq(drafts.jobId, jobId)).orderBy(desc(drafts.id)).all();
}

/** One draft. */
export function getDraft(db: AppDb, id: number): Draft | undefined {
  return db.select().from(drafts).where(eq(drafts.id, id)).get();
}

/** A job's latest draft. */
export function latestDraft(db: AppDb, jobId: number): Draft | undefined {
  return db.select().from(drafts).where(eq(drafts.jobId, jobId)).orderBy(desc(drafts.id)).get();
}

/** Your saved answers' questions. */
export function savedQuestions(db: AppDb): string[] {
  return db.select({ question: answers.question }).from(answers).orderBy(asc(answers.id)).all().map((a) => a.question);
}

export type Answer = typeof answers.$inferSelect;

/** Your saved answers, in the order you added them. */
export function listAnswers(db: AppDb): Answer[] {
  return db.select().from(answers).orderBy(asc(answers.id)).all();
}

/** The answers with these words in their question or text. */
export function findAnswers(list: Answer[], q: string): Answer[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((a) => words.every((w) => `${a.question} ${a.answer}`.toLowerCase().includes(w)));
}

/** Saves one answer from Settings: changes the one with this id, or adds it. False when another answer already has this question. */
export function putAnswer(db: AppDb, a: { id?: number; question: string; answer: string }): boolean {
  const clash = db.select({ id: answers.id }).from(answers).where(eq(answers.question, a.question)).get();
  if (clash && clash.id !== a.id) return false;
  const updatedAt = new Date().toISOString();
  if (a.id) db.update(answers).set({ question: a.question, answer: a.answer, updatedAt }).where(eq(answers.id, a.id)).run();
  else db.insert(answers).values({ question: a.question, answer: a.answer, updatedAt }).run();
  return true;
}

export function deleteAnswer(db: AppDb, id: number) {
  db.delete(answers).where(eq(answers.id, id)).run();
}

/** Saves answers; an answer to a question already saved replaces the old one. Returns how many were new. */
export function saveAnswers(db: AppDb, rows: { question: string; answer: string }[]): number {
  let added = 0;
  for (const { question, answer } of rows) {
    const updatedAt = new Date().toISOString();
    const known = db.select({ id: answers.id }).from(answers).where(eq(answers.question, question)).get();
    if (known) db.update(answers).set({ answer, updatedAt }).where(eq(answers.id, known.id)).run();
    else {
      db.insert(answers).values({ question, answer, updatedAt }).run();
      added++;
    }
  }
  return added;
}
