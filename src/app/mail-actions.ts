"use server";
/**
 * Sending email: setting up your address in Settings → Email, a test to yourself, and sending a person the email
 * on their card. Each returns what went wrong in plain words, or null. Nothing here sends by itself.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { sendTest, sendToContact } from "@/mail/outbox";
import { checkSender, SendError, SenderInput, serverOf, type MailSender } from "@/mail/send";

const problem = (err: unknown) => (err instanceof SendError ? err.message : err instanceof z.ZodError ? (err.issues[0]?.message ?? "Check the fields.") : "Something went wrong.");

/**
 * Logs in to your provider's server with the address and app password (nothing is sent) and saves them when it
 * works. An empty password keeps the saved one.
 */
export async function saveMailSender(input: SenderInput): Promise<string | null> {
  try {
    const db = getDb();
    const v = SenderInput.parse(input);
    const saved = getSetting(db, "mailSender");
    // Providers show app passwords in groups ("abcd efgh ijkl mnop"): the spaces aren't part of them.
    const typed = v.provider === "other" ? v.password : v.password.replace(/\s+/g, "");
    const password = typed || (saved && saved.address === v.address ? saved.password : "");
    if (!password) return "Paste your app password.";
    const sender: MailSender = { provider: v.provider, ...serverOf(v), address: v.address, name: v.name, password, savedAt: new Date().toISOString(), testedAt: null };
    await checkSender(sender);
    setSetting(db, "mailSender", sender);
    refresh();
    return null;
  } catch (err) {
    return problem(err);
  }
}

/** Forgets the address and app password. Revoke the password at your provider too. */
export async function removeMailSender(): Promise<void> {
  setSetting(getDb(), "mailSender", null);
  refresh();
}

/** Sends you a test email from yourself. */
export async function sendTestEmail(): Promise<string | null> {
  try {
    await sendTest(getDb());
    refresh();
    return null;
  } catch (err) {
    return problem(err);
  }
}

const SendOpts = z.object({ attachCv: z.boolean(), again: z.boolean() });

/** Sends this person the email saved on their card: only from the confirm dialog's Send. */
export async function sendContactEmail(contactId: number, opts: z.input<typeof SendOpts>): Promise<string | null> {
  try {
    await sendToContact(getDb(), z.number().int().positive().parse(contactId), SendOpts.parse(opts));
    refresh();
    return null;
  } catch (err) {
    return problem(err);
  }
}
