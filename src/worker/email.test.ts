import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openTab, startBrowser } from "@/apply/browser";
import { findBrowsers } from "@/apply/browsers";
import { connect, pageById } from "@/apply/tabs";
import { addStep } from "@/db/applications";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { canEmail, contactsOf, getContact, saveContactSearch } from "@/db/contacts";
import { markSent } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { jobs, runs } from "@/db/schema";
import { emailFindHandler, emailReadHandler } from "./email";
import { tick } from "./loop";

// A throwaway headless browser (the first Chromium one found), as in the form-filling tests, and the fake finder in src/apply/fakes.
// The port the browser picks as it starts: Windows can reserve a fixed one (src/apply/browser.ts).
const testBrowser = findBrowsers()[0]?.exe;
let PORT = 0;
let server: Server;
let site = "";
let profile = "";
let browser: Browser;
let db: AppDb;

beforeAll(async () => {
  if (!testBrowser) return;
  server = createServer((req, res) => {
    const file = path.join(__dirname, "..", "apply", "fakes", path.basename((req.url ?? "/").split("?")[0]));
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      return void res.writeHead(404).end();
    }
    res.writeHead(200, { "content-type": "text/html" }).end(body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  profile = mkdtempSync(path.join(os.tmpdir(), "job-hunt-test-brave-"));
  // No port given: the browser picks one and writes it in the profile, as for the real apply browser.
  PORT = await startBrowser({ profile, exe: testBrowser, extra: ["--headless=new", "--disable-gpu"] });
  expect(PORT).toBeGreaterThan(0);
  browser = await connect(PORT);
}, 30_000);

afterAll(async () => {
  if (!testBrowser) return;
  const session = await browser.newBrowserCDPSession();
  await session.send("Browser.close").catch(() => undefined);
  server.close();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

const handlers = () => ({
  "email-find": emailFindHandler({ open: () => openTab(`${site}/mailmeteor.html`, PORT), browser: () => connect(PORT) }),
  "email-read": emailReadHandler({ browser: () => connect(PORT) }),
});

/** A sent application at Acme (acme.com) with this person found for it; their contact id. */
function person(name: string, website: string | null = "acme.com") {
  const jobId = db.insert(jobs).values({ key: `acme|${name}|de`, source: "web", sourceId: name, url: "https://jobs.example.com/acme/1", title: "Backend Engineer", company: "Acme GmbH", stage: "drafted" }).returning({ id: jobs.id }).get().id;
  markSent(db, jobId, true);
  saveContactSearch(db, jobId, null, { website, websiteChecked: true, emails: [], thrown: [], people: [{ name, role: "Recruiter", kind: "recruiter", sourceUrl: "https://acme.com/team", check: "page", linkedinUrl: null, mayHaveLeft: false, why: null }] }, null);
  return { jobId, contactId: contactsOf(db, jobId)!.people[0].id };
}

async function run(kind: "email-find" | "email-read", ids: { jobId: number; contactId: number }) {
  const id = queueRun(db, kind, ids);
  await tick(db, handlers());
  return db.select().from(runs).where(eq(runs.id, id)).get()!;
}

/** You, pressing Find in the tab the app filled. */
async function pressFind(contactId: number) {
  const page = (await pageById(browser, getContact(db, contactId)!.finderTab!))!;
  await page.click("button[type=submit]");
  await page.waitForSelector(".email-finder__text:not(:has-text('Searching'))");
}

describe.skipIf(!testBrowser)("finding an email with Mailmeteor", () => {
  it("types the name and the site, presses nothing, then reads the verified address after you press Find", async () => {
    const ids = person("Dana Tester");
    expect(await run("email-find", ids)).toMatchObject({ status: "done", error: null });
    const tab = getContact(db, ids.contactId)!.finderTab!;
    // The tab was opened over another connection: this one may hear of it a moment later.
    const page = await vi.waitFor(async () => (await pageById(browser, tab)) ?? Promise.reject(new Error("no such tab yet")), { timeout: 10_000 });
    expect(await page.inputValue("#fullName")).toBe("Dana Tester");
    expect(await page.inputValue("#domain")).toBe("acme.com");
    expect(await page.locator("#result").innerText()).toBe("");

    // Before you press Find, reading says so and keeps waiting.
    expect(await run("email-read", ids)).toMatchObject({ status: "done", summary: "Nothing yet: press FIND EMAIL in the Mailmeteor tab, then Get the result" });
    expect(getContact(db, ids.contactId)).toMatchObject({ finderTab: tab, email: null });

    await pressFind(ids.contactId);
    expect(await run("email-read", ids)).toMatchObject({ status: "done", summary: "dana.tester@acme.com: verified by Mailmeteor" });
    const contact = getContact(db, ids.contactId)!;
    expect(contact).toMatchObject({ email: "dana.tester@acme.com", emailStatus: "valid", emailFrom: "mailmeteor", finderTab: null });
    expect(canEmail(contact)).toBe(true);
    expect(await pageById(browser, tab)).toBeNull();
  }, 60_000);

  it("keeps an address it couldn't verify, but it can't be emailed; and says when there is none", async () => {
    const risky = person("Risky Person");
    await run("email-find", risky);
    await pressFind(risky.contactId);
    await run("email-read", risky);
    const contact = getContact(db, risky.contactId)!;
    expect(contact).toMatchObject({ email: "risky.person@acme.com", emailStatus: "risky" });
    expect(canEmail(contact)).toBe(false);

    const nobody = person("Nobody Here");
    await run("email-find", nobody);
    await pressFind(nobody.contactId);
    expect(await run("email-read", nobody)).toMatchObject({ summary: "Mailmeteor found no address for Nobody Here" });
    expect(getContact(db, nobody.contactId)).toMatchObject({ email: null, emailStatus: "not found" });
  }, 60_000);

  it("types the company's name when no site is known", async () => {
    const ids = person("Dana Tester", null);
    await run("email-find", ids);
    const page = (await pageById(browser, getContact(db, ids.contactId)!.finderTab!))!;
    expect(await page.inputValue("#domain")).toBe("Acme GmbH");
  }, 60_000);

  it("saves nothing when Mailmeteor fails, the tab was closed, or it now holds someone else", async () => {
    const broken = person("Broken Person");
    await run("email-find", broken);
    await pressFind(broken.contactId);
    expect((await run("email-read", broken)).error).toMatch(/^Mailmeteor said "Oops, it didn't work"/);
    expect(getContact(db, broken.contactId)!.email).toBeNull();

    const other = person("Dana Tester");
    await run("email-find", other);
    const page = (await pageById(browser, getContact(db, other.contactId)!.finderTab!))!;
    await page.fill("#fullName", "Someone Else");
    expect((await run("email-read", other)).error).toBe('The Mailmeteor tab now holds a search for "Someone Else". Press Find their email again.');

    await page.close();
    expect((await run("email-read", other)).error).toBe("The Mailmeteor tab was closed. Press Find their email again.");
    expect(getContact(db, other.contactId)!.finderTab).toBeNull();
  }, 60_000);

  it("does nothing for a rejected application, and a new search keeps the address of a person found again", async () => {
    const ids = person("Dana Tester");
    await run("email-find", ids);
    await pressFind(ids.contactId);
    await run("email-read", ids);

    const again = contactsOf(db, ids.jobId)!;
    saveContactSearch(db, ids.jobId, null, { website: "acme.com", websiteChecked: true, emails: [], thrown: [], people: again.people.map((p) => ({ name: p.name, role: p.role, kind: p.kind, sourceUrl: p.sourceUrl, check: p.check, linkedinUrl: null, mayHaveLeft: false, why: null })) }, null);
    const kept = contactsOf(db, ids.jobId)!.people[0];
    expect(kept.id).not.toBe(ids.contactId);
    expect(kept).toMatchObject({ email: "dana.tester@acme.com", emailStatus: "valid", emailFrom: "mailmeteor" });

    addStep(db, ids.jobId, { stage: "rejected", note: null, day: null });
    expect((await run("email-find", { jobId: ids.jobId, contactId: kept.id })).error).toMatch(/no longer listed/);
  }, 60_000);
});
