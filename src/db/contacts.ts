/**
 * The people you could write to about an application you sent, from its last contact search. A new search
 * replaces the last one (keeping the addresses and messages of the same people); a rejection deletes both, since
 * there's nobody left to write to about it.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { CheckedSearch } from "@/contacts/check";
import { normalize } from "@/lib/text";
import type { AppDb } from "./client";
import type { Run } from "./runs";
import { contacts, contactSearches, runs, type ContactMessages, type EMAIL_FROM } from "./schema";

export type Contact = typeof contacts.$inferSelect;
export type ContactSearch = typeof contactSearches.$inferSelect;

/** Whose search it is: an application's (by its job) or a company's. */
export type SearchOwner = { jobId: number; companyId?: undefined } | { companyId: number; jobId?: undefined };

/** A person found, with what only a company search gives: a few words about them and their GitHub profile. */
export type FoundPerson = CheckedSearch["people"][number] & { about?: string | null; githubUrl?: string | null };

/**
 * Saves a checked search for this job or company in place of its last one, people and all. A person found again
 * keeps their address and messages.
 */
export function saveContactSearch(db: AppDb, owner: SearchOwner | number, runId: number | null, found: Omit<CheckedSearch, "people"> & { people: FoundPerson[] }, notes: string | null): number {
  const by: SearchOwner = typeof owner === "number" ? { jobId: owner } : owner;
  const ownContacts = by.jobId ? eq(contacts.jobId, by.jobId) : eq(contacts.companyId, by.companyId!);
  const ownSearches = by.jobId ? eq(contactSearches.jobId, by.jobId) : eq(contactSearches.companyId, by.companyId!);
  return db.transaction((tx) => {
    const known = new Map(
      tx
        .select()
        .from(contacts)
        .where(ownContacts)
        .all()
        .filter((c) => c.emailStatus || c.messages)
        .map((c) => [normalize(c.name), { email: c.email, emailStatus: c.emailStatus, emailFrom: c.emailFrom, emailAt: c.emailAt, messages: c.messages }]),
    );
    tx.delete(contactSearches).where(ownSearches).run();
    const { id } = tx
      .insert(contactSearches)
      .values({ jobId: by.jobId ?? null, companyId: by.companyId ?? null, runId, website: found.website, websiteChecked: found.websiteChecked, emails: found.emails, thrown: found.thrown, notes })
      .returning({ id: contactSearches.id })
      .get();
    if (found.people.length) tx.insert(contacts).values(found.people.map((p) => ({ ...p, ...known.get(normalize(p.name)), jobId: by.jobId ?? null, companyId: by.companyId ?? null, searchId: id }))).run();
    return id;
  });
}

/** This job's last search and the people it kept, in the order Claude ranked them; null before any search. */
export function contactsOf(db: AppDb, jobId: number): { search: ContactSearch; people: Contact[] } | null {
  const search = db.select().from(contactSearches).where(eq(contactSearches.jobId, jobId)).orderBy(desc(contactSearches.id)).limit(1).get();
  if (!search) return null;
  return { search, people: db.select().from(contacts).where(eq(contacts.searchId, search.id)).orderBy(asc(contacts.id)).all() };
}

/** This company's last search and the people it kept; null before any search. */
export function contactsOfCompany(db: AppDb, companyId: number): { search: ContactSearch; people: Contact[] } | null {
  const search = db.select().from(contactSearches).where(eq(contactSearches.companyId, companyId)).orderBy(desc(contactSearches.id)).limit(1).get();
  if (!search) return null;
  return { search, people: db.select().from(contacts).where(eq(contacts.searchId, search.id)).orderBy(asc(contacts.id)).all() };
}

export const getContact = (db: AppDb, id: number): Contact | undefined => db.select().from(contacts).where(eq(contacts.id, id)).get();

/** Whether you can email this person: Mailmeteor verified the address, or you marked it as verified there. */
export const canEmail = (c: Pick<Contact, "email" | "emailStatus">) => !!c.email && c.emailStatus === "valid";

/** The apply browser tab where Mailmeteor waits for you, or null once it's read or gone. */
export function setFinderTab(db: AppDb, id: number, tab: string | null) {
  db.update(contacts).set({ finderTab: tab }).where(eq(contacts.id, id)).run();
}

/** Saves what was found for this person: an address and its status, or no address ("not found"). */
export function saveEmail(db: AppDb, id: number, found: { email: string | null; status: string; from: (typeof EMAIL_FROM)[number] }) {
  db.update(contacts)
    .set({ email: found.email, emailStatus: found.status, emailFrom: found.from, emailAt: new Date().toISOString(), finderTab: null })
    .where(eq(contacts.id, id))
    .run();
}

/** The texts written for this person, in place of the last ones. */
export function saveMessages(db: AppDb, id: number, messages: ContactMessages) {
  db.update(contacts).set({ messages }).where(eq(contacts.id, id)).run();
}

export function clearEmail(db: AppDb, id: number) {
  db.update(contacts).set({ email: null, emailStatus: null, emailFrom: null, emailAt: null, finderTab: null }).where(eq(contacts.id, id)).run();
}

/** The email runs (filling Mailmeteor, reading it) of these people, the newest of each: to show if one is going or how it ended. */
export function emailRunsOf(db: AppDb, contactIds: number[]): Map<number, Run> {
  if (!contactIds.length) return new Map();
  const rows = db
    .select()
    .from(runs)
    .where(and(inArray(runs.kind, ["email-find", "email-read"]), sql`json_extract(${runs.params}, '$.contactId') in (${sql.join(contactIds.map((id) => sql`${id}`), sql`, `)})`))
    .orderBy(asc(runs.id))
    .all();
  return new Map(rows.map((r) => [Number((r.params as { contactId: number }).contactId), r]));
}

/** Deletes this job's searches and people. */
export function dropContacts(db: Pick<AppDb, "delete">, jobId: number) {
  db.delete(contactSearches).where(eq(contactSearches.jobId, jobId)).run();
}
