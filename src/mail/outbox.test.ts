import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { SendMailOptions } from "nodemailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applications } from "@/db/applications";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { getCompany, stepsOf } from "@/db/companies";
import { contactsOf, contactsOfCompany, saveContactSearch, saveEmail, saveMessages, type Contact } from "@/db/contacts";
import { queueRun } from "@/db/runs";
import { companies, drafts, jobs, notifications, runs, sentEmails, type CompanyStage } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { tick } from "@/worker/loop";
import { addressOf, mailHandler, replyQuery } from "@/worker/mail";
import { sendStateOf, sendToContact } from "./outbox";
import { SendError, type MakeTransport } from "./send";

let db: AppDb;
let sent: SendMailOptions[];
let drafts_dir: string;

/** A mail server, faked: it takes every email and keeps it here. */
const fake: MakeTransport = () => ({
  verify: async () => true,
  sendMail: async (m) => (sent.push(m), { messageId: `<m${sent.length}@example.com>`, accepted: [m.to], rejected: [] }),
});
const failing: MakeTransport = () => ({ verify: async () => true, sendMail: async () => Promise.reject(Object.assign(new Error("Invalid login"), { code: "EAUTH", responseCode: 535 })) });

const texts = { subject: "Graduate developer interested in Acme", email: "Hello,\n\nI applied for the backend role.\n\nTest Person", note: "Hi", followUp: "Thanks", flags: [], writtenAt: "2026-12-20T10:00:00Z", editedAt: null };
const found = (name: string) => ({ name, role: "Talent Lead", kind: "recruiter" as const, sourceUrl: "https://acme.example/team", check: "page" as const, linkedinUrl: null, mayHaveLeft: false, why: null });
const search = (people: string[]) => ({ website: "acme.example", websiteChecked: true, emails: [], thrown: [], people: people.map(found) });

/** Someone you can email: a verified address and written messages. */
function ready(c: Contact, address: string) {
  saveEmail(db, c.id, { email: address, status: "valid", from: "mailmeteor" });
  saveMessages(db, c.id, texts);
}

/** An application you sent, with a draft whose CV PDF is in its folder, and Dana Tester to write to. */
function application(): { jobId: number; dana: Contact } {
  const jobId = db.insert(jobs).values({ key: "acme|backend|pt", source: "web", sourceId: "b", url: "https://example.com/b", title: "Junior Backend Engineer", company: "Acme", stage: "drafted", sentAt: "2026-12-18T10:00:00Z" }).returning({ id: jobs.id }).get().id;
  mkdirSync(path.join(drafts_dir, "acme-backend"));
  writeFileSync(path.join(drafts_dir, "acme-backend", "Test Person - CV.pdf"), "%PDF-1.4 test");
  db.insert(drafts).values({ jobId, cv: { summary: "", lines: {}, skills: {} }, letter: { company: "Acme", role: "Junior Backend Engineer", greeting: "Dear team,", paragraphs: [] }, answers: [], keywords: [], folder: "acme-backend", flags: [], model: "test" }).run();
  saveContactSearch(db, { jobId }, null, search(["Dana Tester"]), null);
  ready(contactsOf(db, jobId)!.people[0], "dana@acme.example");
  return { jobId, dana: contactsOf(db, jobId)!.people[0] };
}

function company(stage: CompanyStage = "people"): { companyId: number; paula: Contact } {
  const companyId = db.insert(companies).values({ country: "nl", name: "Globex", key: "globex", source: "register", stage }).returning({ id: companies.id }).get().id;
  saveContactSearch(db, { companyId }, null, search(["Paula Sample"]), null);
  ready(contactsOfCompany(db, companyId)!.people[0], "paula@globex.example");
  return { companyId, paula: contactsOfCompany(db, companyId)!.people[0] };
}

const sender = () => setSetting(db, "mailSender", { provider: "gmail", host: "smtp.gmail.com", port: 465, address: "test.person@example.com", name: "Test Person", password: "abcdefghijklmnop", savedAt: "2026-12-24T10:00:00Z" });

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  sent = [];
  drafts_dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-outbox-"));
  process.env.JOB_HUNT_DRAFTS = drafts_dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_DRAFTS;
  vi.unstubAllGlobals();
});

describe("emailing a person", () => {
  it("won't send before you set up sending, or to an address that isn't verified", async () => {
    const { dana } = application();
    await expect(sendToContact(db, dana.id, { attachCv: false, again: false }, fake)).rejects.toThrow("Set up sending first: Settings → Email.");
    sender();
    saveEmail(db, dana.id, { email: "dana@acme.example", status: "unverified", from: "you" });
    await expect(sendToContact(db, dana.id, { attachCv: false, again: false }, fake)).rejects.toThrow("Their address isn't verified");
    expect(sent).toEqual([]);
  });

  it("sends the saved text from you, keeps it, notes it on the application, and asks before a second one", async () => {
    sender();
    const { jobId, dana } = application();
    expect(sendStateOf(db, dana)).toEqual({ from: "Test Person <test.person@example.com>", emailed: null, attachment: "Test Person - CV.pdf", left: 15 });

    await sendToContact(db, dana.id, { attachCv: true, again: false }, fake);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: { name: "Test Person", address: "test.person@example.com" }, to: { name: "Dana Tester", address: "dana@acme.example" }, subject: texts.subject, text: texts.email });
    expect(sent[0].attachments).toEqual([{ filename: "Test Person - CV.pdf", path: path.join(drafts_dir, "acme-backend", "Test Person - CV.pdf") }]);
    expect(db.select().from(sentEmails).get()).toMatchObject({ contactId: dana.id, jobId, toAddress: "dana@acme.example", attachment: "Test Person - CV.pdf", messageId: "<m1@example.com>", repliedAt: null });
    expect(applications(db)[0].steps.map((s) => s.note)).toEqual(["Emailed Dana Tester (Talent Lead): “Graduate developer interested in Acme”"]);
    expect(sendStateOf(db, dana)).toMatchObject({ emailed: { repliedAt: null }, left: 14 });

    await expect(sendToContact(db, dana.id, { attachCv: false, again: false }, fake)).rejects.toThrow(/^You emailed them on /);
    await sendToContact(db, dana.id, { attachCv: false, again: true }, fake);
    expect(sent).toHaveLength(2);
    expect(sent[1].attachments).toBeUndefined();
  });

  it("still knows you emailed someone after a new search replaces their card", async () => {
    sender();
    const { jobId, dana } = application();
    await sendToContact(db, dana.id, { attachCv: false, again: false }, fake);
    saveContactSearch(db, { jobId }, null, search(["Dana Tester"]), null);
    const again = contactsOf(db, jobId)!.people[0];
    expect(again.id).not.toBe(dana.id);
    expect(sendStateOf(db, again).emailed).not.toBeNull();
    expect(db.select().from(sentEmails).get()?.contactId).toBeNull();
  });

  it("stops at the most emails a day", async () => {
    sender();
    setSetting(db, "emailsPerDay", 1);
    const { dana } = application();
    const { paula } = company();
    await sendToContact(db, dana.id, { attachCv: false, again: false }, fake);
    await expect(sendToContact(db, paula.id, { attachCv: false, again: false }, fake)).rejects.toThrow("That's 1 emails today, the most a day: send more tomorrow.");
    expect(sendStateOf(db, paula).left).toBe(0);
  });

  it("moves a company to contacted, but never back from a later stage", async () => {
    sender();
    const { companyId, paula } = company("people");
    expect(sendStateOf(db, paula).attachment).toBeNull();
    await sendToContact(db, paula.id, { attachCv: false, again: false }, fake);
    expect(getCompany(db, companyId)?.stage).toBe("contacted");
    expect(stepsOf(db, companyId).at(-1)).toMatchObject({ stage: "contacted", note: "Emailed Paula Sample (Talent Lead): “Graduate developer interested in Acme”" });

    db.update(companies).set({ stage: "interview" }).where(eq(companies.id, companyId)).run();
    await sendToContact(db, paula.id, { attachCv: false, again: true }, fake);
    expect(getCompany(db, companyId)?.stage).toBe("interview");
    expect(stepsOf(db, companyId).at(-1)?.stage).toBeNull();
  });

  it("keeps nothing when the server refuses, and says why", async () => {
    sender();
    const { dana } = application();
    const err = await sendToContact(db, dana.id, { attachCv: false, again: false }, failing).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SendError);
    expect((err as Error).message).toContain("didn't take your address and app password");
    expect(db.select().from(sentEmails).all()).toEqual([]);
    expect(applications(db)[0].steps).toEqual([]);
  });
});

/** Google, faked: a token, a search that returns these messages, and each message. */
function fakeGoogle(mails: { id: string; from: string; subject: string; at: string }[]) {
  const searches: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (url.href === "https://oauth2.googleapis.com/token") return json({ access_token: "at" });
      if (url.pathname.endsWith("/messages")) {
        searches.push(url.searchParams.get("q")!);
        return json({ messages: mails.map((m) => ({ id: m.id, threadId: `t-${m.id}` })) });
      }
      const m = mails.find((x) => url.pathname.endsWith(`/messages/${x.id}`))!;
      return json({ id: m.id, threadId: `t-${m.id}`, internalDate: String(Date.parse(m.at)), payload: { mimeType: "text/plain", headers: [{ name: "From", value: m.from }, { name: "Subject", value: m.subject }], body: { data: Buffer.from("Thanks for writing.").toString("base64url") } } });
    }),
  );
  return searches;
}

describe("replies to the emails you sent", () => {
  beforeEach(() => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-reply-"));
    writeFileSync(path.join(dir, "google-oauth.json"), JSON.stringify({ clientId: "test-client", clientSecret: "test-secret" }));
    process.env.JOB_HUNT_GOOGLE_OAUTH = path.join(dir, "google-oauth.json");
    setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: "2026-12-01T10:00:00Z" });
  });

  it("reads the address in a From header", () => {
    expect(addressOf("Paula Sample <Paula@Globex.example>")).toBe("paula@globex.example");
    expect(addressOf("paula@globex.example")).toBe("paula@globex.example");
    expect(addressOf("Paula Sample")).toBe("");
  });

  it("finds a reply with no Claude request, marks it, tells you, and moves the company to replied", async () => {
    sender();
    const { companyId, paula } = company("people");
    await sendToContact(db, paula.id, { attachCv: false, again: false }, fake);
    const sentAt = db.select().from(sentEmails).get()!.sentAt;
    const later = new Date(Date.parse(sentAt) + 3_600_000).toISOString();
    const earlier = new Date(Date.parse(sentAt) - 3_600_000).toISOString();
    expect(replyQuery(db.select().from(sentEmails).all())).toMatch(/^after:\d{4}\/\d+\/\d+ -in:sent -in:chats -in:spam -in:trash from:\(paula@globex\.example\)$/);
    const searches = fakeGoogle([
      { id: "r0", from: "Paula Sample <paula@globex.example>", subject: "An older thread", at: earlier },
      { id: "r1", from: "Someone Else <other@globex.example>", subject: "Re: hello", at: later },
      { id: "r2", from: "Paula Sample <paula@globex.example>", subject: "Re: Graduate developer interested in Acme", at: later },
    ]);
    const runner = vi.fn();
    const id = queueRun(db, "mail");
    await tick(db, { mail: mailHandler({ runner }) });

    expect(db.select().from(runs).where(eq(runs.id, id)).get()).toMatchObject({ status: "done", summary: "1 person you emailed replied" });
    expect(searches).toHaveLength(1);
    expect(runner).not.toHaveBeenCalled();
    expect(db.select().from(sentEmails).get()).toMatchObject({ repliedAt: later, replyGmailId: "r2" });
    expect(db.select().from(notifications).all().map((n) => [n.title, n.href])).toEqual([["Paula Sample replied", `/companies/${companyId}#people`]]);
    expect(getCompany(db, companyId)?.stage).toBe("replied");
    expect(sendStateOf(db, paula).emailed?.repliedAt).toBe(later);

    // Seen once: the next check doesn't look for it again.
    queueRun(db, "mail");
    await tick(db, { mail: mailHandler({ runner }) });
    expect(searches).toHaveLength(1);
  });
});
