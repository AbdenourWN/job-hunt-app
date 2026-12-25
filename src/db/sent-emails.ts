/** The emails the app sent for you, and the replies Gmail checks saw to them. */
import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import type { AppDb } from "./client";
import type { Contact } from "./contacts";
import { sentEmails } from "./schema";

export type SentEmail = typeof sentEmails.$inferSelect;

export function recordSent(db: AppDb, email: typeof sentEmails.$inferInsert): number {
  return db.insert(sentEmails).values(email).returning({ id: sentEmails.id }).get().id;
}

/** The last email you sent this person, about the same application or company: by address, so it outlives their card. */
export function lastSentTo(db: AppDb, person: Pick<Contact, "email" | "jobId" | "companyId">): SentEmail | undefined {
  if (!person.email) return undefined;
  const owner = person.jobId ? eq(sentEmails.jobId, person.jobId) : person.companyId ? eq(sentEmails.companyId, person.companyId) : undefined;
  if (!owner) return undefined;
  return db
    .select()
    .from(sentEmails)
    .where(and(eq(sentEmails.toAddress, person.email.toLowerCase()), owner))
    .orderBy(desc(sentEmails.id))
    .get();
}

/** Local midnight today, as the ISO time the table keeps. */
export function startOfToday(now = new Date()): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** How many emails the app sent today (since local midnight). */
export function sentToday(db: AppDb, now = new Date()): number {
  return db.select({ n: sql<number>`count(*)` }).from(sentEmails).where(gte(sentEmails.sentAt, startOfToday(now))).get()?.n ?? 0;
}

/** Sent emails with no reply seen yet, since this time: what a Gmail check looks for replies to. Oldest first. */
export function awaitingReply(db: AppDb, since: string): SentEmail[] {
  return db
    .select()
    .from(sentEmails)
    .where(and(isNull(sentEmails.repliedAt), gte(sentEmails.sentAt, since)))
    .orderBy(asc(sentEmails.id))
    .all();
}

export function markReplied(db: AppDb, id: number, reply: { at: string; gmailId: string }) {
  db.update(sentEmails).set({ repliedAt: reply.at, replyGmailId: reply.gmailId }).where(eq(sentEmails.id, id)).run();
}
