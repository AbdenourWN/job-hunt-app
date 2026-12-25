"use server";
/**
 * What the screens' buttons do. Each runs in the web program when pressed: it checks what it was sent,
 * queues work for the worker or writes the change, then refreshes the page. None of them asks Claude
 * itself; queued work reaches Claude through the worker, under the daily cap.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { acceptSuggestion, addStep, dismissSuggestion, removeStep } from "@/db/applications";
import { revoke, startConnect } from "@/mail/google";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import { getDb } from "@/db/client";
import { rebuildSearches } from "@/search/save";
import { COUNTRIES } from "@/lib/places";
import { canFix, deleteAnswer, getDraft, putAnswer, setFixDeclined, setFlagCleared } from "@/db/drafts";
import { queueFills } from "@/db/fills";
import { markAllRead, markRead } from "@/db/notifications";
import { AUTO_TASKS, CV_MODES, getSetting, setSetting, type CvMode } from "@/db/settings";
import { dropByYou, dropFromSkippedSites, getJob, markSent, restoreJob } from "@/db/jobs";
import { activeContact, activeForJob, activeRun, queueOnce, queueRun, requestStop } from "@/db/runs";
import { messageFlags, messageSources } from "@/contacts/message";
import { loadCv, loadProfile } from "@/profile/load";
import { applicationOf } from "@/db/applications";
import { deleteDropped } from "@/db/dropped";
import { recycleFolders } from "@/draft/folder";
import { clearEmail, contactsOf, contactsOfCompany, emailRunsOf, getContact, saveEmail, saveMessages } from "@/db/contacts";
import { AddParams } from "@/sources/web";
import { openTab, showTab, startBrowser } from "@/apply/browser";
import { appliedFlags, companyMessageSources } from "@/contacts/company-message";
import { getCompany } from "@/db/companies";
import { addCompanyStep as addStepToCompany, removeCompanyStep as removeStepOfCompany, saveWebsite, topWithoutPeople, unresearched } from "@/db/companies";
import { siteOf } from "@/contacts/check";
import { FIND_WAYS } from "@/companies/find-prompt";
import { COMPANY_SIZES, COMPANY_STAGES, REGISTER_COUNTRIES } from "@/db/schema";
import type { Feature } from "@/setup/checks";
import { closedNow } from "@/setup/gates";

const Id = z.number().int().positive();

/** Whether this feature's setup works. When it doesn't, the page was behind: it refreshes, and the button says what's missing. */
async function isOpen(feature: Feature): Promise<boolean> {
  if (!(await closedNow(getDb(), feature))) return true;
  refresh();
  return false;
}

/** Collect now: the free check follows, and the fit check and drafts when they are on in Settings, Automatic. */
export async function collectNow() {
  if (!(await isOpen("collect"))) return;
  queueOnce(getDb(), "collect");
  refresh();
}

export async function readNotification(id: number) {
  markRead(getDb(), Id.parse(id));
  refresh();
}

export async function readAllNotifications() {
  markAllRead(getDb());
  refresh();
}

/** Settings, Automatic tab: switches one automatic task on or off. */
export async function saveAutoTask(task: string, on: boolean) {
  const db = getDb();
  setSetting(db, "autoTasks", { ...getSetting(db, "autoTasks"), [z.enum(AUTO_TASKS).parse(task)]: z.boolean().parse(on) });
  refresh();
}

/** Settings, Automatic tab: how often the automatic collect or Gmail check runs, in hours. */
export async function saveAutoEvery(task: string, hours: number) {
  const key = z.enum(["collect", "mail"]).parse(task) === "collect" ? "collectEveryHours" : "gmailEveryHours";
  setSetting(getDb(), key, z.number().int().min(1).max(168).parse(hours));
  refresh();
}

/** Fit-checks the jobs that passed the free checks but have no score yet (restored ones too), under the daily cap. */
export async function fitNow() {
  if (!(await isOpen("fit"))) return;
  queueOnce(getDb(), "fit");
  refresh();
}

/**
 * Fit-checks every job with a score again (drafted ones keep theirs), and the ones waiting for one, under the
 * daily cap. False when a fit check is already queued or running: it would score the same jobs.
 */
export async function refitAll(): Promise<boolean> {
  const db = getDb();
  if (!(await isOpen("fit")) || activeRun(db, "fit")) return false;
  queueRun(db, "fit", { again: new Date().toISOString() });
  refresh();
  return true;
}

/**
 * Drafts these jobs whatever their score and today's count, best score first, one after another. No limit of its
 * own: the daily cap and your Claude limit pace it, and Stop ends it after the draft it is on. `mode` is how to make
 * the CV this time; your setting decides without it.
 */
export async function draftJobs(ids: number[], mode?: CvMode) {
  if (!(await isOpen("draft"))) return;
  queueRun(getDb(), "draft", { jobIds: [...new Set(z.array(Id).min(1).max(1000).parse(ids))], ...(mode ? { mode: z.enum(CV_MODES).parse(mode) } : {}) });
  refresh();
}

export async function dropJob(id: number, reason: string) {
  dropByYou(getDb(), Id.parse(id), z.string().trim().min(1).max(500).parse(reason));
  refresh();
}

/** Brings a dropped job back to where it was; nothing automatic drops it again. */
export async function restoreDropped(id: number) {
  restoreJob(getDb(), Id.parse(id));
  refresh();
}

/** Deletes these dropped jobs for good. A collect won't bring them back; their draft folders go to the Recycle Bin. */
export async function deleteDroppedJobs(ids: number[]): Promise<{ deleted: number; foldersLeft: number }> {
  const { deleted, folders } = deleteDropped(getDb(), [...new Set(z.array(Id).min(1).max(20_000).parse(ids))]);
  const foldersLeft = await recycleFolders(folders);
  refresh();
  return { deleted, foldersLeft };
}

/** "Sent it myself", or taking it back. It never sets "applied". */
export async function setSent(id: number, sent: boolean) {
  markSent(getDb(), Id.parse(id), z.boolean().parse(sent));
  refresh();
}

/**
 * Searches the web for people to write to about an application you sent (about $0.21), in place of its last
 * search. Not for a rejected one, and not twice at once.
 */
export async function findContacts(jobId: number) {
  if (!(await isOpen("contacts"))) return;
  const db = getDb();
  const id = Id.parse(jobId);
  const app = applicationOf(db, id);
  if (!app || app.stage === "rejected" || activeContact(db, id)) return;
  queueRun(db, "contact", { jobId: id });
  refresh();
}

/** Writes the email and LinkedIn texts for everyone found for this application (one request, about a draft's price). */
export async function writeMessages(jobId: number) {
  if (!(await isOpen("messages"))) return;
  const db = getDb();
  const id = Id.parse(jobId);
  const app = applicationOf(db, id);
  if (!app || app.stage === "rejected" || !contactsOf(db, id)?.people.length || activeForJob(db, "message", id)) return;
  queueRun(db, "message", { jobId: id });
  refresh();
}

const Texts = z.object({
  subject: z.string().trim().max(300),
  email: z.string().trim().max(5000),
  note: z.string().trim().max(1000),
  followUp: z.string().trim().max(5000),
  referral: z.string().trim().max(5000).optional(),
});

/** Your edits to a person's texts. The free checks run on them again, so the flags show what you changed too. */
export async function editMessages(contactId: number, input: z.input<typeof Texts>) {
  const db = getDb();
  const contact = getContact(db, Id.parse(contactId));
  if (!contact?.messages) return;
  const texts = Texts.parse(input);
  const profile = loadProfile();
  const cv = loadCv();
  if (contact.companyId) {
    const company = getCompany(db, contact.companyId);
    if (!company) return;
    const people = contactsOfCompany(db, company.id)?.people ?? [contact];
    const flags = [...messageFlags(texts, contact, companyMessageSources(profile, cv, company, people), cv, "", isTech(candidateOf(db))), ...appliedFlags(texts)];
    saveMessages(db, contact.id, { ...contact.messages, ...texts, flags, editedAt: new Date().toISOString() });
    refresh();
    return;
  }
  const job = contact.jobId ? getJob(db, contact.jobId) : undefined;
  if (!job?.sentAt) return;
  saveMessages(db, contact.id, { ...contact.messages, ...texts, flags: messageFlags(texts, contact, messageSources(profile, cv, job, contactsOf(db, job.id)?.people ?? [contact]), cv, job.title, isTech(candidateOf(db)), contact.messages.lang), editedAt: new Date().toISOString() });
  refresh();
}

/** Mailmeteor's two steps for one person, queued for the worker: fill its finder, or read its answer. Not twice at once. */
function queueEmail(kind: "email-find" | "email-read", contactId: number) {
  const db = getDb();
  const contact = getContact(db, Id.parse(contactId));
  if (!contact) return;
  const last = emailRunsOf(db, [contact.id]).get(contact.id);
  if (last && (last.status === "queued" || last.status === "running")) return;
  if (kind === "email-read" && !contact.finderTab) return;
  queueRun(db, kind, { contactId: contact.id, ...(contact.jobId ? { jobId: contact.jobId } : { companyId: contact.companyId }) });
  refresh();
}

/** Opens Mailmeteor's finder in the apply browser with this person's name and company typed in. You press Find there. */
export async function findEmail(contactId: number) {
  if (await isOpen("findEmail")) queueEmail("email-find", contactId);
}

/** Reads Mailmeteor's answer from its tab, after you pressed Find. */
export async function getEmailResult(contactId: number) {
  if (await isOpen("findEmail")) queueEmail("email-read", contactId);
}

/** Brings the Mailmeteor tab waiting for this person to the front. False when it's gone. */
export async function showFinder(contactId: number): Promise<boolean> {
  const tab = getContact(getDb(), Id.parse(contactId))?.finderTab;
  return tab ? showTab(tab) : false;
}

const PastedEmail = z.object({
  address: z.string().trim().toLowerCase().regex(/^[^\s@<>()]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/, "That isn't an email address."),
  valid: z.boolean(),
});

/** An address you found yourself. Only one you mark as valid on Mailmeteor can be emailed. */
export async function pasteEmail(contactId: number, input: z.input<typeof PastedEmail>) {
  const db = getDb();
  const contact = getContact(db, Id.parse(contactId));
  if (!contact) return;
  const { address, valid } = PastedEmail.parse(input);
  saveEmail(db, contact.id, { email: address, status: valid ? "valid" : "unverified", from: "you" });
  refresh();
}

export async function removeEmail(contactId: number) {
  clearEmail(getDb(), Id.parse(contactId));
  refresh();
}

/**
 * Add a job: a link, and the posting's text when the link couldn't be read. The worker reads it, checks it,
 * scores it and drafts it (about $0.07). Returns the run, for the page to follow.
 */
export async function addJob(input: { url: string; title?: string; company?: string; location?: string; text?: string }): Promise<number> {
  const params = AddParams.omit({ jobId: true }).parse(Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === "string" && v.trim())));
  if (params.text && (!params.title || !params.company)) throw new Error("With pasted text, the title and the company are needed too.");
  const closed = await closedNow(getDb(), "fit");
  if (closed) throw new Error(closed.why);
  const id = queueRun(getDb(), "add", params);
  refresh();
  return id;
}


const SearchSettings = z.object({
  days: z.number().int().min(1).max(60),
  perCollect: z.number().int().min(1).max(60),
  focusPages: z.number().int().min(1).max(10),
  focusUnstated: z.boolean(),
  linkedInOn: z.boolean(),
  skipSites: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).max(50),
});

/**
 * Settings, Search tab: how far back, whether LinkedIn is searched, its places per collect
 * and pages per focus country, and the sites to skip. The places are your location lists. Jobs you have from a site you now skip are dropped:
 * returns how many.
 */
export async function saveSearchSettings(input: z.input<typeof SearchSettings>): Promise<number> {
  const v = SearchSettings.parse(input);
  const db = getDb();
  const searches = getSetting(db, "searches");
  setSetting(db, "searches", { ...searches, days: v.days, linkedin: { ...searches.linkedin, perCollect: v.perCollect } });
  setSetting(db, "focusPages", v.focusPages);
  setSetting(db, "focusUnstated", v.focusUnstated);
  setSetting(db, "linkedInOn", v.linkedInOn);
  const sites = [...new Set(v.skipSites)];
  setSetting(db, "skipSites", sites);
  const dropped = dropFromSkippedSites(db, sites);
  refresh();
  return dropped;
}

const Code = z.string().refine((c) => COUNTRIES.some((k) => k.code === c), "Not a country the app knows");
const LocationLists = z
  .array(
    z.object({
      id: z.string().regex(/^[a-z0-9-]{1,40}$/),
      name: z.string().trim().min(1).max(60),
      active: z.boolean(),
      remote: z.boolean(),
      places: z
        .array(
          z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("country"), code: Code, focus: z.boolean().optional() }),
            z.object({ kind: z.literal("city"), name: z.string().trim().min(2).max(60), country: Code }),
          ]),
        )
        .max(200),
    }),
  )
  .min(1)
  .max(50)
  .refine((lists) => lists.some((l) => l.active && (l.places.length || l.remote)), "Switch on at least one list that has a place, or remote jobs.");

/** Settings, Search tab: your location lists. The ones switched on are where the next collect searches. */
export async function saveLocationLists(input: z.input<typeof LocationLists>) {
  const db = getDb();
  setSetting(db, "locationLists", LocationLists.parse(input));
  rebuildSearches(db);
  refresh();
}

const AnswerInput = z.object({ id: Id.optional(), question: z.string().trim().min(3).max(500), answer: z.string().trim().min(1).max(5000) });

/** Settings, Answers tab: saves one answer. False when another answer already has this question. */
export async function saveAnswer(input: z.input<typeof AnswerInput>): Promise<boolean> {
  const ok = putAnswer(getDb(), AnswerInput.parse(input));
  if (ok) refresh();
  return ok;
}

export async function removeAnswer(id: number) {
  deleteAnswer(getDb(), Id.parse(id));
  refresh();
}

/** The draft and its job, when fixes can be asked for or applied on it now. */
function fixableDraft(id: number) {
  const db = getDb();
  const draft = getDraft(db, Id.parse(id));
  const job = draft && getJob(db, draft.jobId);
  return draft && job && canFix(db, draft, job) ? draft : null;
}

/** Suggest fixes: one Claude request for this draft's flags, under the daily cap. It changes nothing but the list of suggestions. */
export async function suggestFixes(draftId: number) {
  if (!(await isOpen("draft"))) return;
  const draft = fixableDraft(draftId);
  if (draft) queueRun(getDb(), "fix", { draftId: draft.id });
  refresh();
}

/** Declines one suggestion, or takes that back. A declined one is never applied and isn't suggested again. */
export async function declineFix(draftId: number, index: number, declined: boolean) {
  const draft = fixableDraft(draftId);
  if (draft) setFixDeclined(getDb(), draft, z.number().int().min(0).parse(index), z.boolean().parse(declined));
  refresh();
}

/** You agree a flag needs no change: it comes off the draft and the ones made from it. Or you take that back. */
export async function clearFlag(draftId: number, index: number, cleared: boolean) {
  const draft = fixableDraft(draftId);
  if (draft) setFlagCleared(getDb(), draft, z.number().int().min(0).parse(index), z.boolean().parse(cleared));
  refresh();
}

/** Applies the suggestions you ticked, by their place in the list. No Claude: the worker makes a new draft and keeps this one. */
export async function applyDraftFixes(draftId: number, picks: number[]) {
  if (!(await isOpen("draft"))) return;
  const draft = fixableDraft(draftId);
  if (draft) queueRun(getDb(), "revise", { draftId: draft.id, picks: [...new Set(z.array(z.number().int().min(0)).min(1).max(100).parse(picks))] });
  refresh();
}

/**
 * Fill a draft's application form in the apply browser: open the job's form in a new tab first ("open"), or
 * fill the tab you're on ("current"). The worker does it; it never submits the form.
 */
export async function fillForm(draftId: number, how: "open" | "current") {
  if (!(await isOpen("fill"))) return;
  queueRun(getDb(), "fill", { draftId: Id.parse(draftId), open: z.enum(["open", "current"]).parse(how) === "open" });
  refresh();
}

/**
 * Open and fill several drafts' forms, one after another, each in its own tab. LinkedIn jobs are left to you.
 * Returns how many were queued and why the others weren't.
 */
export async function fillForms(draftIds: number[]) {
  if (!(await isOpen("fill"))) return { queued: 0, linkedIn: 0, busy: 0 };
  const counts = queueFills(getDb(), z.array(Id).min(1).max(20).parse(draftIds));
  refresh();
  return counts;
}

/** Brings a filled form's tab to the front of the apply browser. False when the tab or the browser is closed. */
export async function showForm(targetId: string): Promise<boolean> {
  return showTab(z.string().regex(/^[A-Za-z0-9]{8,64}$/).parse(targetId));
}

/**
 * Opens a job's posting in a new tab of the apply browser and fills nothing: no worker, no Claude. The address
 * comes from your database, never from the page. Null when it opened, otherwise why it didn't.
 */
export async function openJob(jobId: number): Promise<string | null> {
  const job = getJob(getDb(), Id.parse(jobId));
  if (!job) return "That job no longer exists.";
  try {
    await openTab(job.url);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** Starts the apply browser, with its own profile, so you can sign in to job sites in it. Returns what went wrong, or null. */
export async function openApplyBrowser(): Promise<string | null> {
  try {
    await startBrowser();
  } catch (err) {
    return (err as Error).message;
  }
  refresh();
  return null;
}

const StepInput = z
  .object({
    stage: z.enum(["heard", "interview", "offer", "rejected"]).nullable(),
    note: z.string().trim().max(2000).transform((s) => s || null).nullable(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .refine((s) => s.stage || s.note, "Pick a stage or write a note.");

/** An application you sent: move it (heard back, interview, offer, rejected) or add a note. Nothing is sent anywhere. */
export async function addApplicationStep(jobId: number, input: z.input<typeof StepInput>) {
  addStep(getDb(), Id.parse(jobId), StepInput.parse(input));
  refresh();
}

/** Undoes a move or a note. */
export async function removeApplicationStep(id: number) {
  removeStep(getDb(), Id.parse(id));
  refresh();
}

/**
 * Settings → Email, Connect: returns the address of Google's sign-in page, where you approve read-only access.
 * Google then sends your browser back to the app, which keeps the connection.
 */
export async function connectGmail(): Promise<string> {
  return startConnect(({ refreshToken, email }) => {
    setSetting(getDb(), "gmail", { refreshToken, email, connectedAt: new Date().toISOString() });
  });
}

/** Forgets the Gmail connection and tells Google to drop it. */
export async function disconnectGmail() {
  const db = getDb();
  const link = getSetting(db, "gmail");
  if (link) await revoke(link.refreshToken);
  setSetting(db, "gmail", null);
  refresh();
}

/** Check Gmail: looks for new emails about your applications (read-only). */
export async function checkGmail() {
  if (!(await isOpen("mailCheck"))) return;
  queueOnce(getDb(), "mail");
  refresh();
}

/** A Gmail suggestion: accepting makes it a step of the application; dismissing drops it. */
export async function decideSuggestion(emailId: number, accept: boolean) {
  const db = getDb();
  if (z.boolean().parse(accept)) acceptSuggestion(db, Id.parse(emailId));
  else dismissSuggestion(db, Id.parse(emailId));
  refresh();
}

export async function stopRun(id: number) {
  requestStop(getDb(), Id.parse(id));
  refresh();
}

/** A country the app knows, by its two-letter code, or null for every country. */
const Country = z.string().refine((c) => COUNTRIES.some((k) => k.code === c), "The app doesn't know that country.").nullable();

const CompanyPrefsInput = z.object({
  sizes: z.array(z.enum(COMPANY_SIZES)),
  likes: z.string().trim().max(300),
  avoid: z.string().trim().max(300),
});

/** Companies: keeps the sizes and sectors you want, for the next searches and their research. */
export async function saveCompanyPrefs(prefs: z.input<typeof CompanyPrefsInput>) {
  setSetting(getDb(), "companyPrefs", CompanyPrefsInput.parse(prefs));
  refresh();
}

const FindInput = z.object({ country: Country, how: z.enum(FIND_WAYS), prefs: CompanyPrefsInput });

/**
 * Companies: finds new companies in one country, or in every country of your location lists, the way you picked. One
 * search at a time: false when one is already queued or running.
 */
export async function findCompanies(input: z.input<typeof FindInput>): Promise<boolean> {
  const { country, how, prefs } = FindInput.parse(input);
  const db = getDb();
  if (!(await isOpen("companies")) || activeRun(db, "companies")) return false;
  setSetting(db, "companyPrefs", prefs);
  queueRun(db, "companies", { country, how });
  refresh();
  return true;
}

/** Companies: reads this country's sponsor register again now. False when a reading is already queued or running. */
export async function readRegister(country: string): Promise<boolean> {
  const db = getDb();
  if (activeRun(db, "register")) return false;
  queueRun(db, "register", { country: z.enum(REGISTER_COUNTRIES).parse(country) });
  refresh();
  return true;
}

const CompanyStepInput = z
  .object({
    stage: z.enum(COMPANY_STAGES).nullable(),
    note: z.string().trim().max(2000).transform((s) => s || null).nullable(),
  })
  .refine((s) => s.stage || s.note, "Pick a stage or write a note.");

/** A company: move it to a stage, or add a note. Nothing is sent anywhere. */
export async function addCompanyStep(companyId: number, input: z.input<typeof CompanyStepInput>) {
  addStepToCompany(getDb(), Id.parse(companyId), CompanyStepInput.parse(input));
  refresh();
}

/** Undoes a company's move or note. */
export async function removeCompanyStep(id: number) {
  removeStepOfCompany(getDb(), Id.parse(id));
  refresh();
}

/** Companies: researches the companies not researched yet, of one country or all (sites, job boards, the AI's summary and fit). */
export async function researchCompanies(country: string | null): Promise<number> {
  if (!(await isOpen("companies"))) return 0;
  const db = getDb();
  const ids = unresearched(db, Country.parse(country));
  if (ids.length) queueRun(db, "research", { companyIds: ids });
  refresh();
  return ids.length;
}

/** One company: research it, or again, whatever its site shows (its site, job board, the AI's summary and fit). */
export async function researchCompany(id: number) {
  if (!(await isOpen("companies"))) return;
  queueRun(getDb(), "research", { companyIds: [Id.parse(id)], anyway: true });
  refresh();
}

/** One company: its website as you give it ("acme.com" or a link), then research it with that site. Null when fine, else why not. */
export async function setCompanyWebsite(id: number, site: string): Promise<string | null> {
  const db = getDb();
  const clean = siteOf(z.string().trim().max(300).parse(site));
  if (!clean) return "That isn't a company website: give its address, like acme.com.";
  saveWebsite(db, Id.parse(id), clean, true);
  if (await isOpen("companies")) queueRun(db, "research", { companyIds: [id], anyway: true });
  refresh();
  return null;
}

/** One company: searches what people say about working there (a web search). False when one is already queued for it. */
export async function findOpinions(id: number): Promise<boolean> {
  if (!(await isOpen("companies"))) return false;
  const db = getDb();
  const companyId = Id.parse(id);
  const waiting = activeRun(db, "opinions");
  if (waiting && (waiting.params as { companyIds?: number[] }).companyIds?.includes(companyId)) return false;
  queueRun(db, "opinions", { companyIds: [companyId] });
  refresh();
  return true;
}

/** One company: finds people to write to there (its team page, GitHub, then a web search). False when one is queued already. */
export async function findCompanyPeople(id: number): Promise<boolean> {
  if (!(await isOpen("companies"))) return false;
  const db = getDb();
  const companyId = Id.parse(id);
  const waiting = activeRun(db, "people");
  if (waiting && (waiting.params as { companyIds?: number[] }).companyIds?.includes(companyId)) return false;
  queueRun(db, "people", { companyIds: [companyId] });
  refresh();
  return true;
}

/** Companies: finds people at the best-fitting researched companies, of one country or all, that have no search yet. Returns how many. */
export async function findPeopleForTop(country: string | null, how: number): Promise<number> {
  if (!(await isOpen("companies"))) return 0;
  const db = getDb();
  const ids = topWithoutPeople(db, Country.parse(country), z.number().int().min(1).max(25).parse(how));
  if (ids.length) queueRun(db, "people", { companyIds: ids });
  refresh();
  return ids.length;
}

/** A company: writes the email and LinkedIn texts for everyone found there, before any application. */
export async function writeCompanyMessages(companyId: number) {
  if (!(await isOpen("messages"))) return;
  const db = getDb();
  const id = Id.parse(companyId);
  if (!contactsOfCompany(db, id)?.people.length) return;
  const waiting = activeRun(db, "company-message");
  if (waiting && (waiting.params as { companyId?: number }).companyId === id) return;
  queueRun(db, "company-message", { companyId: id });
  refresh();
}
