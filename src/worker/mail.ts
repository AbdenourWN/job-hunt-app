/**
 * The "mail" run: a Gmail check. It searches your mail (read-only) for emails that name a company you applied
 * to, reads the ones no check saw before, and asks Claude once what those about an application are. A
 * confirmation shows the application as Applied; anything else becomes a suggestion you accept or dismiss.
 * Emails that name no application cost nothing: no Claude request. Their text is never kept.
 *
 * It also looks for replies from the people you emailed from the app (plain code, no Claude): a reply marks the
 * email replied, tells you, and moves a company to "replied".
 */
import { askAI } from "@/ai/ask";
import type { ClaudeRunner } from "@/claude/cli";
import { applications, type Application } from "@/db/applications";
import { addCompanyStep, getCompany } from "@/db/companies";
import { awaitingReply, markReplied, type SentEmail } from "@/db/sent-emails";
import type { AppDb } from "@/db/client";
import { knownGmailIds, saveEmail } from "@/db/emails";
import { notify } from "@/db/notifications";
import type { CompanyStage, MailKind } from "@/db/schema";
import { getSetting, setSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { accessToken, GmailExpired, readMessage, searchMessages, type MailMessage } from "@/mail/google";
import { candidatesFor, mailQuery } from "@/mail/match";
import { MailAnswer, MAIL_SYSTEM, mailPrompt } from "@/mail/prompt";
import type { Handler } from "./loop";

/** At most this many new emails a check, and this many in one Claude request. */
const MAX_EMAILS = 50;
const PER_REQUEST = 15;

/** What a notification says of an email about an application. */
const MAIL_TITLES: Record<Exclude<MailKind, "unrelated">, (company: string) => string> = {
  confirmation: (c) => `${c} confirmed your application`,
  heard: (c) => `${c} replied`,
  interview: (c) => `${c}: an interview`,
  offer: (c) => `${c}: an offer`,
  rejected: (c) => `${c}: a rejection`,
};

export interface MailDeps {
  runner?: ClaudeRunner;
}

function save(db: AppDb, runId: number, msg: MailMessage, about: { jobId: number | null; kind: MailKind; day: string | null; summary: string | null }) {
  const status = about.kind === "confirmation" || about.kind === "unrelated" ? "none" : "pending";
  saveEmail(db, { gmailId: msg.gmailId, threadId: msg.threadId, from: msg.from, subject: msg.subject, receivedAt: msg.receivedAt, runId, status, ...about });
}

/** How long after you email someone the check still looks for their reply. */
const REPLY_DAYS = 60;
/** Stages a reply moves a company on from. */
const BEFORE_REPLIED: CompanyStage[] = ["found", "researched", "people", "contacted"];

/** The address in a From header: "Dana Tester <dana@acme.example>" or a bare address. Lowercased. */
export function addressOf(from: string): string {
  const inside = /<([^<>\s]+@[^<>\s]+)>/.exec(from)?.[1] ?? /[^\s<>"]+@[^\s<>"]+/.exec(from)?.[0] ?? "";
  return inside.toLowerCase();
}

/** The Gmail search for replies from these people since the first of these emails went out. */
export function replyQuery(waiting: SentEmail[]): string | null {
  const addresses = [...new Set(waiting.map((w) => w.toAddress))];
  if (!addresses.length) return null;
  const first = new Date(Math.min(...waiting.map((w) => Date.parse(w.sentAt))) - 86_400_000);
  const day = `${first.getUTCFullYear()}/${first.getUTCMonth() + 1}/${first.getUTCDate()}`;
  return `after:${day} -in:sent -in:chats -in:spam -in:trash from:(${addresses.join(" OR ")})`;
}

/** Marks the emails these messages reply to, tells you, and moves companies on. Returns how many people replied. */
function saveReplies(db: Parameters<Handler>[0]["db"], waiting: SentEmail[], messages: MailMessage[]): number {
  const open = new Map(waiting.map((w) => [w.id, w]));
  let people = 0;
  for (const msg of [...messages].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))) {
    const from = addressOf(msg.from);
    const answered = [...open.values()].filter((w) => w.toAddress === from && w.sentAt < msg.receivedAt);
    if (!answered.length) continue;
    people++;
    for (const w of answered) {
      markReplied(db, w.id, { at: msg.receivedAt, gmailId: msg.gmailId });
      open.delete(w.id);
    }
    const last = answered[answered.length - 1];
    const href = last.companyId ? `/companies/${last.companyId}#people` : last.jobId ? `/jobs/${last.jobId}#contacts` : "/";
    notify(db, { kind: "mail", title: `${last.toName} replied`, body: msg.subject, href, key: `reply:${msg.gmailId}` });
    const company = last.companyId ? getCompany(db, last.companyId) : undefined;
    if (company) addCompanyStep(db, company.id, { stage: BEFORE_REPLIED.includes(company.stage) ? "replied" : null, note: `${last.toName} replied: “${msg.subject}”` });
  }
  return people;
}

export function mailHandler(deps: MailDeps = {}): Handler {
  return async ({ db, run, progress }) => {
    const link = getSetting(db, "gmail");
    if (!link) throw new Error("Gmail isn't connected: connect it in Settings → Email.");
    if (link.expired) throw new GmailExpired();
    const apps = applications(db);
    const q = mailQuery(apps);
    const waiting = awaitingReply(db, new Date(Date.now() - REPLY_DAYS * 86_400_000).toISOString());
    const rq = replyQuery(waiting);
    if (!q && !rq) return "No applications to look for yet: press Sent it myself on a draft you sent";

    progress(0, 3, "Searching Gmail");
    const read: MailMessage[] = [];
    let replied = 0;
    try {
      const token = await accessToken(link.refreshToken);
      if (rq) {
        const replies: MailMessage[] = [];
        for (const m of await searchMessages(token, rq, MAX_EMAILS)) replies.push(await readMessage(token, m.id));
        replied = saveReplies(db, waiting, replies);
      }
      if (q) {
        const found = await searchMessages(token, q, MAX_EMAILS);
        const known = knownGmailIds(db, found.map((m) => m.id));
        const fresh = found.filter((m) => !known.has(m.id));
        if (fresh.length) progress(1, 3, `Reading ${plural(fresh.length, "email")}`);
        for (const m of fresh) read.push(await readMessage(token, m.id));
      }
    } catch (err) {
      if (err instanceof GmailExpired) setSetting(db, "gmail", { ...link, expired: true });
      throw err;
    }
    const repliedNote = replied ? `${plural(replied, "person", "people")} you emailed replied` : null;
    if (!read.length) return repliedNote ?? "No new emails about your applications";

    const counts: Record<MailKind, number> = { confirmation: 0, heard: 0, interview: 0, offer: 0, rejected: 0, unrelated: 0 };
    const matched = read.map((msg) => ({ msg, candidates: candidatesFor(msg, apps) }));
    // An email that names no application you sent before it came isn't about one: no need to ask.
    for (const { msg } of matched.filter((m) => !m.candidates.length)) {
      save(db, run.id, msg, { jobId: null, kind: "unrelated", day: null, summary: null });
      counts.unrelated++;
    }
    const toAsk = matched.filter((m) => m.candidates.length);
    for (let start = 0; start < toAsk.length; start += PER_REQUEST) {
      const chunk = toAsk.slice(start, start + PER_REQUEST);
      progress(2, 3, `Asking Claude about ${plural(toAsk.length, "email")}`);
      const answer = await askAI(
        db,
        { task: "gmail", purpose: "mail", system: MAIL_SYSTEM, prompt: mailPrompt(apps, chunk), schema: MailAnswer, model: getSetting(db, "gmailModel"), effort: getSetting(db, "gmailEffort") ?? undefined, runId: run.id },
        deps.runner,
      );
      const byNumber = new Map(answer.emails.map((a) => [a.n, a]));
      chunk.forEach(({ msg, candidates }, i) => {
        const a = byNumber.get(i + 1);
        const app: Application | undefined = a?.application ? apps[a.application - 1] : undefined;
        // Claude may only pick one of the applications the email names.
        const about = a && app && candidates.includes(app) && a.kind !== "unrelated" ? a : null;
        const kind = about?.kind ?? "unrelated";
        save(db, run.id, msg, { jobId: about ? app!.job.id : null, kind, day: kind === "interview" ? (about?.day ?? null) : null, summary: about?.summary ?? null });
        counts[kind]++;
        if (app && about && kind !== "unrelated") notify(db, { kind: "mail", title: MAIL_TITLES[kind](app.job.company), body: about.summary ?? msg.subject, href: `/jobs/${app.job.id}#application`, key: `mail:${msg.gmailId}` });
      });
    }

    const suggestions = counts.heard + counts.interview + counts.offer + counts.rejected;
    const parts = [plural(read.length, "new email")];
    if (repliedNote) parts.push(repliedNote);
    if (counts.confirmation) parts.push(`${plural(counts.confirmation, "confirmation")} (Applied)`);
    if (suggestions) parts.push(`${plural(suggestions, "suggestion")} to look at`);
    if (counts.unrelated) parts.push(`${counts.unrelated} not about your applications`);
    return `${parts[0]}: ${parts.slice(1).join(", ")}`;
  };
}
