/**
 * Emailing a person you found: the text saved on their card, to their verified address, from you. Only when you
 * press Send in the confirm dialog; one at a time; at most `emailsPerDay` a day. What's sent is kept, and the
 * company moves to "contacted" (an application gets a note).
 */
import path from "node:path";
import { addStep } from "@/db/applications";
import type { AppDb } from "@/db/client";
import { addCompanyStep, getCompany } from "@/db/companies";
import { canEmail, getContact, type Contact } from "@/db/contacts";
import { latestDraft } from "@/db/drafts";
import type { CompanyStage } from "@/db/schema";
import { lastSentTo, recordSent, sentToday } from "@/db/sent-emails";
import { getSetting, setSetting } from "@/db/settings";
import { draftPdf } from "@/draft/folder";
import { day } from "@/lib/format";
import { sendMail, SendError, smtpTransport, type MakeTransport } from "./send";

/** Stages before "contacted": sending moves a company on from these, never back from a later one. */
const BEFORE_CONTACTED: CompanyStage[] = ["found", "researched", "people"];

/** The CV made for this person's application, to attach: the latest draft's PDF. Null for a company's people. */
export function cvFor(db: AppDb, person: Pick<Contact, "jobId">): { filename: string; path: string } | null {
  if (!person.jobId) return null;
  const folder = latestDraft(db, person.jobId)?.folder;
  const file = folder ? draftPdf(folder, "cv") : null;
  return file ? { filename: path.basename(file), path: file } : null;
}

/** What a person's Send button needs to know. */
export interface SendState {
  /** "Name <address>" you send from, or null before you set up sending. */
  from: string | null;
  emailed: { sentAt: string; repliedAt: string | null } | null;
  /** The CV's file name, when there is one to attach. */
  attachment: string | null;
  /** Emails left today. */
  left: number;
}

export function sendStateOf(db: AppDb, person: Contact): SendState {
  const sender = getSetting(db, "mailSender");
  const last = lastSentTo(db, person);
  return {
    from: sender ? `${sender.name} <${sender.address}>` : null,
    emailed: last ? { sentAt: last.sentAt, repliedAt: last.repliedAt } : null,
    attachment: cvFor(db, person)?.filename ?? null,
    left: Math.max(0, getSetting(db, "emailsPerDay") - sentToday(db)),
  };
}

// One email at a time: a second press while one is going is refused, not queued.
let sending = false;

/**
 * Sends this person their email. `again` must be true when you emailed them before. Throws a SendError, in
 * plain words, when it can't: nothing is recorded then.
 */
export async function sendToContact(db: AppDb, contactId: number, opts: { attachCv: boolean; again: boolean }, make: MakeTransport = smtpTransport): Promise<{ sentAt: string }> {
  if (sending) throw new SendError("Another email is going out: wait a few seconds.");
  sending = true;
  try {
    const person = getContact(db, contactId);
    if (!person) throw new SendError("That person is no longer on the list: a new search replaced them.");
    if (!canEmail(person)) throw new SendError("Their address isn't verified: write to them on LinkedIn instead.");
    const texts = person.messages;
    if (!texts?.subject.trim() || !texts.email.trim()) throw new SendError("Their email has no subject or text yet.");
    const sender = getSetting(db, "mailSender");
    if (!sender) throw new SendError("Set up sending first: Settings → Email.");
    const before = lastSentTo(db, person);
    if (before && !opts.again) throw new SendError(`You emailed them on ${day(before.sentAt)}.`);
    const limit = getSetting(db, "emailsPerDay");
    if (sentToday(db) >= limit) throw new SendError(`That's ${limit} emails today, the most a day: send more tomorrow.`);
    const cv = opts.attachCv ? cvFor(db, person) : null;
    if (opts.attachCv && !cv) throw new SendError("The CV for this application isn't there anymore.");

    const messageId = await sendMail(sender, { to: { name: person.name, address: person.email! }, subject: texts.subject.trim(), text: texts.email.trim(), attachments: cv ? [cv] : undefined }, make);
    const sentAt = new Date().toISOString();
    recordSent(db, {
      contactId: person.id,
      jobId: person.jobId,
      companyId: person.companyId,
      toName: person.name,
      toAddress: person.email!.toLowerCase(),
      fromAddress: sender.address,
      subject: texts.subject.trim(),
      text: texts.email.trim(),
      attachment: cv?.filename ?? null,
      messageId,
      sentAt,
    });
    const note = `Emailed ${person.name} (${person.role}): “${texts.subject.trim()}”`;
    if (person.companyId) {
      const company = getCompany(db, person.companyId);
      if (company) addCompanyStep(db, company.id, { stage: BEFORE_CONTACTED.includes(company.stage) ? "contacted" : null, note });
    } else if (person.jobId) {
      try {
        addStep(db, person.jobId, { stage: null, note, day: null });
      } catch {
        // Not sent yet as an application: the email is still kept.
      }
    }
    return { sentAt };
  } finally {
    sending = false;
  }
}

/** Sends you a short test email from yourself, to see sending works. */
export async function sendTest(db: AppDb, make: MakeTransport = smtpTransport): Promise<void> {
  const sender = getSetting(db, "mailSender");
  if (!sender) throw new SendError("Set up sending first.");
  await sendMail(sender, { to: { name: sender.name, address: sender.address }, subject: "Job Hunt: test email", text: "This is a test from Job Hunt. Sending from the app works.\n\nThe app sends an email only when you press Send in its confirm dialog." }, make);
  setSetting(db, "mailSender", { ...sender, testedAt: new Date().toISOString() });
}
