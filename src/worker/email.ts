/**
 * Finding a person's email address with Mailmeteor (src/contacts/finder.ts), in two runs around your press:
 *
 * - "email-find" opens the finder in a new tab of the apply browser, types the person's name and the company's
 *   site (its name when no site is known) and lets go of the browser. You press Find EMAIL there.
 * - "email-read" connects again, reads the answer off that tab and saves it on the person, then closes the tab.
 *
 * Nothing is clicked and no search starts without you. Only an address Mailmeteor marked valid can be emailed.
 */
import type { Browser } from "playwright-core";
import { z } from "zod";
import { openTab } from "@/apply/browser";
import { applyBrowser, pageById } from "@/apply/tabs";
import { FINDER_URL, fillFinder, readFinder } from "@/contacts/finder";
import { applicationOf } from "@/db/applications";
import { getCompany } from "@/db/companies";
import { contactsOf, contactsOfCompany, getContact, saveEmail, setFinderTab, type Contact } from "@/db/contacts";
import { normalize } from "@/lib/text";
import type { Handler } from "./loop";

export const EmailParams = z.object({ contactId: z.number().int().positive(), jobId: z.number().int().positive().optional(), companyId: z.number().int().positive().optional() });

export interface EmailDeps {
  /** A new connection to the browser; the tests pass a throwaway one. The run closes it. */
  browser?: () => Promise<Browser>;
  /** Opens a page in a new tab and returns the tab's id; the tests open a fake finder. */
  open?: (url: string) => Promise<string>;
}

/**
 * The person, if they're still listed for an application you sent that isn't rejected, or at a company you track;
 * and what Mailmeteor gets as their company: its site, or its name when no site is known.
 */
function personOf(db: Parameters<Handler>[0]["db"], contactId: number): { contact: Contact; company: string } {
  const contact = getContact(db, contactId);
  if (!contact) throw new Error("That person is no longer listed: the search was redone or the application closed.");
  if (contact.companyId) {
    const company = getCompany(db, contact.companyId);
    if (!company) throw new Error("That company is no longer tracked.");
    return { contact, company: company.website ?? contactsOfCompany(db, company.id)?.search.website ?? company.name };
  }
  if (!contact.jobId) throw new Error("That person belongs to no application or company.");
  const app = applicationOf(db, contact.jobId);
  if (!app || app.stage === "rejected") throw new Error("That application was rejected: there's nobody to write to about it.");
  const site = contactsOf(db, contact.jobId)?.search.website;
  return { contact, company: site ?? app.draft?.letter.company ?? app.job.company };
}

/** Runs `work` on a new connection, and always lets go of the browser after. */
async function connected<T>(deps: EmailDeps, work: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await (deps.browser ?? applyBrowser)();
  try {
    return await work(browser);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

export function emailFindHandler(deps: EmailDeps = {}): Handler {
  return async ({ db, run, progress }) => {
    const { contactId } = EmailParams.parse(run.params);
    const { contact, company } = personOf(db, contactId);
    progress(0, 2, "Opening Mailmeteor");
    const tab = await (deps.open ?? openTab)(FINDER_URL);
    progress(1, 2, "Typing their name");
    await connected(deps, async (browser) => {
      const page = await pageById(browser, tab);
      if (!page) throw new Error("The Mailmeteor tab closed before the app could type in it. Press Find their email again.");
      await fillFinder(page, contact.name, company);
    });
    setFinderTab(db, contactId, tab);
    progress(2, 2, "Done");
    return `Mailmeteor is ready for ${contact.name}: press FIND EMAIL in the apply browser, then Get the result`;
  };
}

export function emailReadHandler(deps: EmailDeps = {}): Handler {
  return async ({ db, run }) => {
    const { contactId } = EmailParams.parse(run.params);
    const { contact } = personOf(db, contactId);
    if (!contact.finderTab) throw new Error("Press Find their email first.");
    const tab = contact.finderTab;

    return connected(deps, async (browser) => {
      const page = await pageById(browser, tab);
      if (!page) {
        setFinderTab(db, contactId, null);
        throw new Error("The Mailmeteor tab was closed. Press Find their email again.");
      }
      const { asked, result } = await readFinder(page);
      if (normalize(asked) !== normalize(contact.name)) throw new Error(`The Mailmeteor tab now holds a search for "${asked}". Press Find their email again.`);
      switch (result.kind) {
        case "not searched":
          return "Nothing yet: press FIND EMAIL in the Mailmeteor tab, then Get the result";
        case "searching":
          return "Mailmeteor is still searching: Get the result again in a moment";
        case "error":
          throw new Error(`Mailmeteor said "${result.headline}". Its check may have refused the browser: press FIND EMAIL in that tab again, or paste the address yourself.`);
        case "none":
          saveEmail(db, contactId, { email: null, status: "not found", from: "mailmeteor" });
          await page.close().catch(() => undefined);
          return `Mailmeteor found no address for ${contact.name}`;
        case "found":
          if (normalize(result.name) !== normalize(contact.name)) throw new Error(`Mailmeteor's answer is for "${result.name}", not ${contact.name}. Press Find their email again.`);
          saveEmail(db, contactId, { email: result.email, status: result.status, from: "mailmeteor" });
          await page.close().catch(() => undefined);
          return `${result.email}: ${result.status === "valid" ? "verified by Mailmeteor" : `Mailmeteor couldn't verify it (${result.status})`}`;
      }
    });
  };
}
