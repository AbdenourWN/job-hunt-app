/**
 * The "message" run: writes the email and the two LinkedIn texts for everyone found for one application, in one
 * Claude request with no tools (src/contacts/message.ts). Each person's texts replace their last ones, with the
 * free checks' flags. Nothing is sent: you edit them, then send.
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import { MessageAnswer, messageFlags, messagePrompt, messageSources, messageSystem } from "@/contacts/message";
import { applicationOf } from "@/db/applications";
import { appliedFlags, companyMessagePrompt, companyMessageSources, companyMessageSystem } from "@/contacts/company-message";
import { getCompany } from "@/db/companies";
import { writeIn } from "@/draft/language";
import { contactsOf, contactsOfCompany, saveMessages } from "@/db/contacts";
import { notify } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { loadCv, loadProfile } from "@/profile/load";
import type { Handler } from "./loop";

export const MessageParams = z.object({ jobId: z.number().int().positive() });

export function messageHandler(runner?: ClaudeRunner): Handler {
  return async ({ db, run, progress }) => {
    const { jobId } = MessageParams.parse(run.params);
    const app = applicationOf(db, jobId);
    if (!app || app.stage === "rejected") throw new Error("Only an application you sent, not rejected, has people to write to.");
    const people = contactsOf(db, jobId)?.people ?? [];
    if (!people.length) throw new Error("There's nobody to write to yet: Find a contact first.");
    const profile = loadProfile();
    const cv = loadCv();
    const letter = app.draft?.letter;
    const company = letter?.company ?? app.job.company;
    // The same language as the letter they may read beside it.
    const lang = letter ? (letter.lang ?? "en") : writeIn(app.job, candidateOf(db));

    progress(0, 1, `Writing to ${plural(people.length, "person", "people")}`);
    const answer = await askAI(
      db,
      {
        task: "message", purpose: "message",
        system: messageSystem(profile, cv, candidateOf(db)),
        prompt: messagePrompt(app.job, letter, app.stage !== "sent", people, new Date(), lang),
        schema: MessageAnswer,
        model: getSetting(db, "messageModel"),
        effort: getSetting(db, "messageEffort") ?? undefined,
        runId: run.id,
      },
      runner,
    );

    // Rejected, or searched again, while Claude wrote: write to nobody who's gone.
    const now = contactsOf(db, jobId)?.people ?? [];
    const sources = messageSources(profile, cv, app.job, people);
    const writtenAt = new Date().toISOString();
    const written: string[] = [];
    people.forEach((person, i) => {
      const texts = answer.people.find((p) => p.n === i + 1);
      if (!texts || !now.some((c) => c.id === person.id)) return;
      // Only a team member refers: a referral ask written for anyone else is dropped.
      const referral = person.kind === "team member" ? texts.referral.trim() : "";
      const clean = { subject: texts.subject.trim(), email: texts.email.trim(), note: texts.note.trim(), followUp: texts.followUp.trim(), referral };
      saveMessages(db, person.id, { ...clean, flags: messageFlags(clean, person, sources, cv, letter?.role ?? app.job.title, isTech(candidateOf(db)), lang), ...(lang === "en" ? {} : { lang }), writtenAt, editedAt: null });
      written.push(person.name);
    });
    progress(1, 1, "Done");

    if (written.length) notify(db, { kind: "contacts", title: `Messages ready for ${company}`, body: `To ${written.join(", ")}: read them, then send`, href: `/jobs/${jobId}#contacts`, key: `messages:${run.id}` });
    const missing = people.length - written.length;
    return `${plural(written.length, "person", "people")} written to${missing ? `; ${missing} missing from Claude's answer` : ""}`;
  };
}

export const CompanyMessageParams = z.object({ companyId: z.number().int().positive() });

/**
 * The "company-message" run: the same texts for everyone found at a company you track, before any application
 * (src/contacts/company-message.ts). Nothing is sent.
 */
export function companyMessageHandler(runner?: ClaudeRunner): Handler {
  return async ({ db, run, progress }) => {
    const { companyId } = CompanyMessageParams.parse(run.params);
    const company = getCompany(db, companyId);
    if (!company) throw new Error("That company is no longer tracked.");
    const people = contactsOfCompany(db, companyId)?.people ?? [];
    if (!people.length) throw new Error("There's nobody to write to yet: Find people first.");
    const profile = loadProfile();
    const cv = loadCv();

    progress(0, 1, `Writing to ${plural(people.length, "person", "people")}`);
    const answer = await askAI(
      db,
      {
        task: "message", purpose: "company-message",
        system: companyMessageSystem(profile, cv, candidateOf(db)),
        prompt: companyMessagePrompt(company, people),
        schema: MessageAnswer,
        model: getSetting(db, "messageModel"),
        effort: getSetting(db, "messageEffort") ?? undefined,
        runId: run.id,
      },
      runner,
    );

    // Searched again while Claude wrote: write to nobody who's gone.
    const now = contactsOfCompany(db, companyId)?.people ?? [];
    const sources = companyMessageSources(profile, cv, company, people);
    const writtenAt = new Date().toISOString();
    const written: string[] = [];
    people.forEach((person, i) => {
      const texts = answer.people.find((p) => p.n === i + 1);
      if (!texts || !now.some((c) => c.id === person.id)) return;
      const referral = person.kind === "team member" ? texts.referral.trim() : "";
      const clean = { subject: texts.subject.trim(), email: texts.email.trim(), note: texts.note.trim(), followUp: texts.followUp.trim(), referral };
      saveMessages(db, person.id, { ...clean, flags: [...messageFlags(clean, person, sources, cv, "", isTech(candidateOf(db))), ...appliedFlags(clean)], writtenAt, editedAt: null });
      written.push(person.name);
    });
    progress(1, 1, "Done");

    if (written.length) notify(db, { kind: "contacts", title: `Messages ready for ${company.name}`, body: `To ${written.join(", ")}: read them, then send`, href: `/companies/${companyId}#people`, key: `messages:${run.id}` });
    const missing = people.length - written.length;
    return `${plural(written.length, "person", "people")} written to${missing ? `; ${missing} missing from Claude's answer` : ""}`;
  };
}
