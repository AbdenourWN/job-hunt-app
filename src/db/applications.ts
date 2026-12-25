/**
 * The applications you sent and where each stands. An application starts when you press "Sent it myself"
 * (jobs.sentAt); after that you move it (heard back, interview, offer, rejected) and add notes. "Applied" is
 * never a move: it shows when a Gmail check found the company's confirmation email, the proof it arrived.
 * Other emails Gmail finds are suggestions: a move happens only when you accept one. A rejection deletes the
 * application's contact search: there's nobody left to write to about it.
 */
import { asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { AppDb } from "./client";
import { dropContacts } from "./contacts";
import { latestDraft, type Draft } from "./drafts";
import { emailsByJob, getEmail, type Email } from "./emails";
import type { Job } from "./jobs";
import { applicationSteps, emails, jobs, MOVES, type ApplicationStage, type Move } from "./schema";

export type Step = typeof applicationSteps.$inferSelect;

/** Sent (or confirmed) and nothing heard for this long: the list says so. */
export const QUIET_DAYS = 21;

export interface Application {
  job: Job;
  draft: Draft | undefined;
  /** Oldest first. */
  steps: Step[];
  /** The emails about it, newest first. */
  emails: Email[];
  stage: ApplicationStage;
  /** Gmail suggestions waiting for you. */
  pending: Email[];
  /** When anything last happened: the newest step or email, or the day you sent it. */
  lastAt: string;
  /** Still at "sent" or "applied" after QUIET_DAYS. */
  quiet: boolean;
}

/**
 * Where an application stands: the stage of its newest move. With none, "applied" once a confirmation email
 * came, else "sent". A note alone doesn't move it.
 */
export function stageOf(steps: Step[], confirmed = false): ApplicationStage {
  for (let i = steps.length - 1; i >= 0; i--) {
    const stage = steps[i].stage;
    if (stage) return stage;
  }
  return confirmed ? "applied" : "sent";
}

/** An application's steps, oldest first. */
export function stepsOf(db: AppDb, jobId: number): Step[] {
  return db.select().from(applicationSteps).where(eq(applicationSteps.jobId, jobId)).orderBy(asc(applicationSteps.id)).all();
}

/** Every application, or only one job's, the one where something happened last first. */
export function applications(db: AppDb, now = new Date(), jobId?: number): Application[] {
  const sent = db
    .select()
    .from(jobs)
    .where(jobId === undefined ? isNotNull(jobs.sentAt) : eq(jobs.id, jobId))
    .orderBy(desc(jobs.sentAt))
    .all()
    .filter((j) => j.sentAt);
  const ids = sent.map((j) => j.id);
  const steps = ids.length ? db.select().from(applicationSteps).where(inArray(applicationSteps.jobId, ids)).orderBy(asc(applicationSteps.id)).all() : [];
  const mail = emailsByJob(db, ids);
  const quietSince = new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString();
  return sent
    .map((job) => {
      const own = steps.filter((s) => s.jobId === job.id);
      const about = mail.get(job.id) ?? [];
      const stage = stageOf(own, about.some((e) => e.kind === "confirmation"));
      const lastAt = [job.sentAt!, ...own.map((s) => s.createdAt), ...about.map((e) => e.receivedAt)].sort().pop()!;
      const quiet = (stage === "sent" || stage === "applied") && lastAt <= quietSince;
      return { job, draft: latestDraft(db, job.id), steps: own, emails: about, stage, pending: about.filter((e) => e.status === "pending"), lastAt, quiet };
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** The Applications page's filters, from its address (?q=&stage=&needs=). */
export interface ApplicationFilters {
  /** Words in the title or the company. */
  q?: string;
  stage?: ApplicationStage;
  /** Only the ones with a Gmail suggestion to look at, or with no reply for three weeks. */
  needs?: "mail" | "quiet";
}

export function filterApplications(list: Application[], { q, stage, needs }: ApplicationFilters): Application[] {
  const words = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((a) => {
    const text = `${a.job.title} ${a.job.company} ${a.draft?.letter.company ?? ""}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) return false;
    if (stage && a.stage !== stage) return false;
    if (needs === "mail" && !a.pending.length) return false;
    return needs !== "quiet" || a.quiet;
  });
}

/** One application, or undefined when the job wasn't sent. */
export const applicationOf = (db: AppDb, jobId: number) => applications(db, new Date(), jobId)[0];

/** A move or a note for an application. Only one you sent can have steps. */
export function addStep(db: AppDb, jobId: number, step: { stage: Move | null; note: string | null; day: string | null; emailId?: number }): number {
  const job = db.select({ sentAt: jobs.sentAt }).from(jobs).where(eq(jobs.id, jobId)).get();
  if (!job?.sentAt) throw new Error("Press “Sent it myself” first: tracking starts when you send it.");
  const id = db.insert(applicationSteps).values({ jobId, ...step }).returning({ id: applicationSteps.id }).get().id;
  if (step.stage === "rejected") dropContacts(db, jobId);
  return id;
}

/** Takes a step back out, to undo a move or a note. One taken from a Gmail suggestion makes it a suggestion again. */
export function removeStep(db: AppDb, id: number) {
  db.transaction((tx) => {
    const step = tx.select().from(applicationSteps).where(eq(applicationSteps.id, id)).get();
    if (step?.emailId) tx.update(emails).set({ status: "pending" }).where(eq(emails.id, step.emailId)).run();
    tx.delete(applicationSteps).where(eq(applicationSteps.id, id)).run();
  });
}

/** You agree with a Gmail suggestion: its move becomes a step, with the email's line as the note. */
export function acceptSuggestion(db: AppDb, emailId: number) {
  const email = getEmail(db, emailId);
  if (!email || email.status !== "pending" || !email.jobId || !(MOVES as readonly string[]).includes(email.kind)) throw new Error("That suggestion is gone.");
  const jobId = email.jobId;
  db.transaction((tx) => {
    tx.insert(applicationSteps).values({ jobId, stage: email.kind as Move, note: email.summary, day: email.day, emailId }).run();
    tx.update(emails).set({ status: "accepted" }).where(eq(emails.id, emailId)).run();
    if (email.kind === "rejected") dropContacts(tx, jobId);
  });
}

/** You don't agree: the suggestion goes, the email stays listed. */
export function dismissSuggestion(db: AppDb, emailId: number) {
  db.update(emails).set({ status: "dismissed" }).where(eq(emails.id, emailId)).run();
}
