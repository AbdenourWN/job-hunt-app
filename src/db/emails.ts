/** The emails table's rules: the emails Gmail checks looked at, and the suggestions they made. */
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { AppDb } from "./client";
import { emails } from "./schema";

export type Email = typeof emails.$inferSelect;

/** Which of these Gmail messages a check already looked at. */
export function knownGmailIds(db: AppDb, ids: string[]): Set<string> {
  if (!ids.length) return new Set();
  return new Set(db.select({ id: emails.gmailId }).from(emails).where(inArray(emails.gmailId, ids)).all().map((r) => r.id));
}

export function saveEmail(db: AppDb, email: typeof emails.$inferInsert): number {
  return db.insert(emails).values(email).onConflictDoNothing({ target: emails.gmailId }).returning({ id: emails.id }).get()?.id ?? 0;
}

/** The emails about these jobs (not the unrelated ones), newest first, by job. */
export function emailsByJob(db: AppDb, jobIds: number[]): Map<number, Email[]> {
  const byJob = new Map<number, Email[]>();
  if (!jobIds.length) return byJob;
  const rows = db.select().from(emails).where(and(inArray(emails.jobId, jobIds), ne(emails.kind, "unrelated"))).orderBy(desc(emails.receivedAt)).all();
  for (const e of rows) byJob.set(e.jobId!, [...(byJob.get(e.jobId!) ?? []), e]);
  return byJob;
}

export function getEmail(db: AppDb, id: number): Email | undefined {
  return db.select().from(emails).where(eq(emails.id, id)).get();
}
