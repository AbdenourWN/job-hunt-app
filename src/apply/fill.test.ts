import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { saveAnswers } from "@/db/drafts";
import { latestFill, queueFills } from "@/db/fills";
import { activeFills, queueRun } from "@/db/runs";
import { drafts, jobs, notifications, runs } from "@/db/schema";
import { testCv } from "@/draft/fakes";
import { tick } from "@/worker/loop";
import { fillHandler, formUrl, postingDestination } from "@/worker/fill";
import { openTab, startBrowser } from "./browser";
import { findBrowsers } from "./browsers";
import { connect, currentPage, targetIdOf } from "./tabs";
import { freePort } from "@/test/free-port";
import { bestAnswer, optionFor, planFill } from "./plan";

/** A fake Claude that answers the fields it is shown by their labels, the way the real one is asked to. */
const fakeClaude = () =>
  vi.fn<ClaudeRunner>(async (_args, prompt) => {
    const fields = [...prompt.matchAll(/^\[(\d+)\] (.+?) \((.+)\)$/gm)].map((m) => ({ n: Number(m[1]), label: m[2] }));
    const answer = (label: string) =>
      /why do you want/i.test(label) ? { value: "I build APIs with Python and FastAPI, the work this role describes.", how: "written" }
      : /how did you hear/i.test(label) ? { value: "freehire", how: "fact" }
      : /legally authorized/i.test(label) ? { value: "No", how: "fact" }
      : /languages/i.test(label) ? { value: ["English"], how: "fact" }
      : /additional information/i.test(label) ? { value: "I can start right away.", how: "written" }
      : { value: null, how: "unknown" };
    return {
      json: { type: "result", subtype: "success", is_error: false, structured_output: { fields: fields.map((f) => ({ n: f.n, ...answer(f.label) })) }, total_cost_usd: 0.01, usage: { input_tokens: 3000, output_tokens: 150 } },
      output: "",
      code: 0,
      durationMs: 3000,
    };
  });

const SAVED = [
  { question: "First name", answer: "Test" },
  { question: "Last name", answer: "Person" },
  { question: "Email address", answer: "test.person@example.com" },
  { question: "Phone number", answer: "(+000) 12 345 678" },
  { question: "LinkedIn profile", answer: "https://www.linkedin.com/in/test-person" },
  { question: "Where are you currently based?", answer: "Exampletown, Nowhere" },
  { question: "Will you now or in the future require visa sponsorship?", answer: "Yes, I will need visa sponsorship." },
];

/** A job at this link with a draft, whose files the tests put in drafts/1-acme. */
function addDraft(db: AppDb, url: string) {
  db.insert(jobs).values({ key: `acme|${url}|pt`, source: "web", sourceId: url, url, title: "Junior Backend Engineer", company: "Acme", description: "We build APIs." }).run();
  const job = db.select().from(jobs).orderBy(jobs.id).all().pop()!;
  db.insert(drafts).values({ jobId: job.id, cv: { summary: "backend", lines: {}, skills: {} }, letter: { company: "Acme", role: "Junior Backend Engineer", greeting: "Dear Hiring Team at Acme,", paragraphs: ["I build APIs."] }, answers: [], keywords: [], folder: "1-acme", flags: [], model: "test" }).run();
  return { job, draft: db.select().from(drafts).orderBy(drafts.id).all().pop()! };
}

describe("opening and filling several forms", () => {
  it("queues one fill per draft, leaving out LinkedIn jobs, forms already being filled and dropped jobs", () => {
    const db = openDb(":memory:");
    applyMigrations(db);
    const a = addDraft(db, "https://boards.greenhouse.io/acme/jobs/1");
    const b = addDraft(db, "https://jobs.lever.co/acme/2");
    const c = addDraft(db, "https://www.linkedin.com/jobs/view/3");
    const d = addDraft(db, "https://acme.example/jobs/4");
    db.update(jobs).set({ stage: "dropped" }).where(eq(jobs.id, d.job.id)).run();
    queueRun(db, "fill", { draftId: b.draft.id, open: false });

    expect(queueFills(db, [a.draft.id, b.draft.id, c.draft.id, d.draft.id, a.draft.id])).toEqual({ queued: 1, linkedIn: 1, busy: 1 });
    expect(db.select().from(runs).all().map((r) => r.params)).toEqual([
      { draftId: b.draft.id, open: false },
      { draftId: a.draft.id, open: true },
    ]);
    expect([...activeFills(db).keys()].sort()).toEqual([a.draft.id, b.draft.id].sort());
  });
});

describe("planning a form without Claude", () => {
  it("matches saved answers in other words, and names the option an answer picks", () => {
    expect(bestAnswer("Will you now or in the future require sponsorship for employment visa status?", SAVED)?.question).toBe("Will you now or in the future require visa sponsorship?");
    expect(bestAnswer("Are you legally authorized to work in the EU?", SAVED)).toBeNull();
    expect(optionFor("Yes, I will need visa sponsorship.", ["Yes", "No"])).toBe("Yes");
    expect(optionFor("Maybe", ["Yes", "No"])).toBeNull();
  });

  it("leaves consents, diversity questions, passwords and salary to you, and the rest to Claude", () => {
    const f = (n: string, label: string, kind: "text" | "checkbox" | "select" | "password" | "textarea" = "text") => ({ n, label, kind, required: false, value: null });
    const { planned, leftovers } = planFill(
      [f("1", "First Name"), f("2", "I agree to the privacy policy", "checkbox"), f("3", "Gender", "select"), f("4", "Password", "password"), f("5", "Expected salary"), f("6", "Why us?", "textarea")],
      { cv: testCv(), answers: SAVED, letter: "Dear Team", draftAnswers: [], files: { cv: null, letter: null } },
    );
    expect(planned.get("1")).toMatchObject({ value: "Test", colour: "green" });
    for (const n of ["2", "3", "4", "5"]) expect(planned.get(n)).toMatchObject({ value: null, colour: "red" });
    expect(leftovers.map((l) => l.label)).toEqual(["Why us?"]);
  });

  it("puts your links and contacts only in fields named for them, not in questions that mention them", () => {
    const f = (n: string, label: string, kind: "text" | "url" | "textarea" = "text") => ({ n, label, kind, required: false, value: null });
    const project = "Share an exceptional project you're proud of. Could be your thesis, a GitHub project, a data pipeline, or some other data related project.";
    const { planned, leftovers } = planFill(
      [
        f("1", "GitHub URL", "url"),
        f("2", "Please share a link to your LinkedIn profile"),
        f("3", project, "textarea"),
        f("4", "Describe a website or phone app you built and what you'd change about it today, if you started again from scratch."),
        f("5", "Please leave your GitHub link if you have one", "textarea"),
      ],
      { cv: testCv(), answers: SAVED, letter: "Dear Team", draftAnswers: [], files: { cv: null, letter: null } },
    );
    expect(planned.get("1")).toMatchObject({ value: "https://github.com/example", note: "Your GitHub" });
    expect(planned.get("2")).toMatchObject({ value: "https://www.linkedin.com/in/test-person", note: "Your LinkedIn" });
    // Some forms ask for a link in a text box: a short label still names it.
    expect(planned.get("5")).toMatchObject({ value: "https://github.com/example", note: "Your GitHub" });
    // The questions go to Claude, like any other.
    expect(leftovers.map((l) => l.n)).toEqual(["3", "4"]);
  });

  it("asks freehire where its redirect leads before opening anything, and opens nothing on LinkedIn", async () => {
    const go = "https://freehire.me/api/v1/go/x?src=api";
    const to = (location: string | null) => (async () => new Response(null, { status: location ? 302 : 200, headers: location ? { location } : {} })) as unknown as typeof fetch;
    expect(await postingDestination("https://jobs.lever.co/acme/1", to(null))).toBe("https://jobs.lever.co/acme/1");
    expect(await postingDestination(go, to("https://jobs.lever.co/acme/1?utm_source=freehire.me"))).toBe("https://jobs.lever.co/acme/1?utm_source=freehire.me");
    await expect(postingDestination(go, to(null))).rejects.toThrow("freehire didn't say");

    const testDb = openDb(":memory:");
    applyMigrations(testDb);
    const { job, draft } = addDraft(testDb, go);
    queueRun(testDb, "fill", { draftId: draft.id, open: true });
    const opened = vi.fn();
    const browser = async () => ({ contexts: () => [{ newPage: opened }], close: async () => undefined }) as unknown as Browser;
    await tick(testDb, { fill: fillHandler({ runner: fakeClaude(), browser, fetcher: to("https://www.linkedin.com/jobs/view/123") }) });
    expect(opened).not.toHaveBeenCalled();
    expect(latestFill(testDb, job.id)).toMatchObject({ url: "https://www.linkedin.com/jobs/view/123", targetId: null, fields: [] });
    expect(testDb.select().from(runs).all().at(-1)).toMatchObject({ status: "done", summary: expect.stringContaining("nothing opened or filled") });
  });

  it("opens Lever's and Ashby's form pages, and any other posting as it is", () => {
    expect(formUrl("https://jobs.lever.co/acme/123")).toBe("https://jobs.lever.co/acme/123/apply");
    expect(formUrl("https://jobs.lever.co/acme/123/apply")).toBe("https://jobs.lever.co/acme/123/apply");
    expect(formUrl("https://jobs.ashbyhq.com/acme/uuid")).toBe("https://jobs.ashbyhq.com/acme/uuid/application");
    expect(formUrl("https://job-boards.greenhouse.io/acme/jobs/1")).toBe("https://job-boards.greenhouse.io/acme/jobs/1");
  });
});

// The rest needs a Chromium browser: a throwaway one, headless, on its own port and profile. Never your apply browser.
const testBrowser = findBrowsers()[0]?.exe;
// A free port each run: Windows can reserve a fixed one (src/test/free-port.ts).
let PORT = 0;
describe.skipIf(!testBrowser)("filling a form in a throwaway browser", () => {
  let server: Server;
  let site = "";
  let browser: Browser;
  let profile: string;
  let dir: string;
  let db: AppDb;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const file = path.join(__dirname, "fakes", path.basename((req.url ?? "/").split("?")[0]));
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
    PORT = await freePort();
    await startBrowser({ port: PORT, profile, exe: testBrowser, extra: ["--headless=new", "--disable-gpu"] });
    browser = await connect(PORT);
  }, 30_000);

  afterAll(async () => {
    const session = await browser.newBrowserCDPSession();
    await session.send("Browser.close").catch(() => undefined);
    server.close();
    await new Promise((r) => setTimeout(r, 500));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });

  beforeEach(() => {
    db = openDb(":memory:");
    applyMigrations(db);
    dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-fill-"));
    writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer.", "utf8");
    writeFileSync(path.join(dir, "cv.json"), JSON.stringify(testCv()), "utf8");
    mkdirSync(path.join(dir, "drafts", "1-acme"), { recursive: true });
    writeFileSync(path.join(dir, "drafts", "1-acme", "Test Person - CV.pdf"), "%PDF-1.4 test CV");
    writeFileSync(path.join(dir, "drafts", "1-acme", "Test Person - Cover Letter.pdf"), "%PDF-1.4 test letter");
    process.env.JOB_HUNT_PRIVATE = dir;
    process.env.JOB_HUNT_DRAFTS = path.join(dir, "drafts");
    saveAnswers(db, SAVED);
  });

  /** A job at this fake page with a draft, then a fill run that opens it (or fills the tab you're on). Returns the run and the page it filled. */
  async function fill(page: string, claude = fakeClaude(), open = true) {
    const { job, draft } = addDraft(db, `${site}/${page}`);
    const id = queueRun(db, "fill", { draftId: draft.id, open });
    await tick(db, { fill: fillHandler({ runner: claude, browser: () => connect(PORT), port: PORT }) });
    const run = db.select().from(runs).where(eq(runs.id, id)).get()!;
    const tab = browser.contexts()[0].pages().find((p) => p.url().endsWith(page)) as Page;
    return { run, tab, report: latestFill(db, job.id)!, claude };
  }

  it("fills a Greenhouse-like form from your files, saved answers and one Claude request, and never submits it", async () => {
    const { run, tab, report, claude } = await fill("greenhouse.html");
    expect(run).toMatchObject({ status: "done", summary: "11 of 13 fields filled: 2 to read, 2 for you" });
    expect(claude).toHaveBeenCalledOnce();
    expect(db.select().from(notifications).all()).toMatchObject([{ kind: "form", body: "11 of 13 fields filled: 2 to read, 2 for you", href: `/review/${report.draftId}` }]);

    const page = await tab.evaluate(() => {
      const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
      const file = (id: string) => (window as unknown as { attached: Record<string, string> }).attached[id] ?? null;
      const shown = (id: string) => document.getElementById(id)!.parentElement!.querySelector(".value")!.textContent;
      return {
        names: [v("first_name"), v("last_name"), v("email"), v("phone"), v("linkedin")],
        files: [file("resume"), file("cover_letter")],
        location: shown("loc"),
        visa: shown("visa"),
        why: v("why"),
        source: v("source"),
        gender: v("gender"),
        privacy: (document.getElementById("privacy") as HTMLInputElement).checked,
        submits: (window as unknown as { submits: number }).submits,
      };
    });
    expect(page).toEqual({
      names: ["Test", "Person", "test.person@example.com", "(+000) 12 345 678", "https://www.linkedin.com/in/test-person"],
      files: ["Test Person - CV.pdf", "Test Person - Cover Letter.pdf"],
      location: "Exampletown, Nowhere",
      visa: "Yes",
      why: "I build APIs with Python and FastAPI, the work this role describes.",
      source: "freehire",
      gender: "",
      privacy: false,
      submits: 0,
    });

    const colour = Object.fromEntries(report.fields.map((f) => [f.label, f.colour]));
    expect(colour).toEqual({
      "First Name": "green",
      "Last Name": "green",
      Email: "green",
      Phone: "green",
      "Resume/CV": "green",
      "Cover Letter": "green",
      "LinkedIn Profile": "green",
      "Location (City)": "green",
      "Will you now or in the future require sponsorship for employment visa status?": "green",
      "Why do you want to work at Acme?": "amber",
      "How did you hear about this job?": "amber",
      Gender: "red",
      "I agree to the privacy policy": "red",
    });
    expect(report.fields.find((f) => f.label.startsWith("Why"))).toMatchObject({ savable: true, note: "Written by Claude: read it" });
    // The fields are outlined on the page in their colours.
    expect(await tab.locator('[data-jh-colour="red"]').count()).toBe(2);
  }, 60_000);

  it("fills radio and checkbox groups and leaves a later, hidden step alone", async () => {
    const { run, tab, report } = await fill("lever.html");
    expect(run.status).toBe("done");
    const page = await tab.evaluate(() => ({
      name: (document.getElementById("name") as HTMLInputElement).value,
      github: (document.getElementById("github") as HTMLInputElement).value,
      resume: (document.getElementById("resume") as HTMLInputElement).files?.[0]?.name,
      authorized: (document.querySelector('input[name="authorized"]:checked') as HTMLInputElement | null)?.value,
      languages: [...document.querySelectorAll<HTMLInputElement>('input[name="languages"]:checked')].map((c) => c.value),
      later: (document.getElementById("later") as HTMLInputElement).value,
    }));
    expect(page).toEqual({ name: "Test Person", github: "https://github.com/example", resume: "Test Person - CV.pdf", authorized: "no", languages: ["en"], later: "" });
    expect(report.fields.map((f) => f.label)).not.toContain("A question on the next step");
  }, 60_000);

  it("attaches the CV and the letter on a SuccessFactors form, whose file inputs only exist once its '+' is pressed", async () => {
    const { run, tab, report } = await fill("successfactors.html");
    expect(run.status).toBe("done");
    const page = await tab.evaluate(() => {
      const w = window as unknown as { attached: Record<string, string>; popups: number; submits: number };
      return { attached: w.attached, popups: w.popups, submits: w.submits, popupLeft: !!document.querySelector(".globalCallout") };
    });
    // One press of each "+", nothing else: the form isn't sent.
    expect(page).toEqual({ attached: { "75:_attach": "Test Person - CV.pdf", "77:_attach": "Test Person - Cover Letter.pdf" }, popups: 2, submits: 0, popupLeft: false });
    expect(report.fields.filter((f) => f.kind === "file")).toMatchObject([
      { label: "Resume / CV:", required: true, colour: "green", value: "Test Person - CV.pdf" },
      { label: "Cover Letter:", required: false, colour: "green", value: "Test Person - Cover Letter.pdf" },
    ]);
  }, 60_000);

  it("fills the tab you're on: the form a posting's Apply link opened in a new tab, not the posting", async () => {
    const posting = await browser.contexts()[0].newPage();
    await posting.goto(`${site}/posting.html`);
    // Your click on the posting's Apply: the page opens the form itself, in a new tab you're then looking at.
    await posting.evaluate(() => document.getElementById("apply")!.click());
    await expect.poll(() => browser.contexts()[0].pages().some((p) => p.url().endsWith("from=posting"))).toBe(true);

    const { run, report } = await fill("posting.html", fakeClaude(), false);
    expect(run.status).toBe("done");
    expect(report.url).toMatch(/lever\.html\?from=posting$/);
    const form = browser.contexts()[0].pages().find((p) => p.url().endsWith("from=posting"))!;
    expect(await form.evaluate(() => (document.getElementById("name") as HTMLInputElement).value)).toBe("Test Person");
  }, 60_000);

  it("opens a posting without filling it, in the tab you're then on, which Fill the page I'm on fills", async () => {
    const page = "lever.html?opened=1&from=list";
    const id = await openTab(`${site}/${page}`, PORT);
    // The address arrives whole, "&" and all, and the new tab is the one you look at.
    await expect.poll(async () => (await currentPage(browser, PORT))?.url()).toBe(`${site}/${page}`);
    const tab = (await currentPage(browser, PORT))!;
    expect(await targetIdOf(tab)).toBe(id);
    expect(await tab.evaluate(() => (document.getElementById("name") as HTMLInputElement).value)).toBe("");
    expect(db.select().from(runs).all()).toEqual([]);
    await expect(openTab("file:///C:/Windows/win.ini", PORT)).rejects.toThrow("Only web pages open in the apply browser.");

    const { run, report } = await fill(page, fakeClaude(), false);
    expect(run.status).toBe("done");
    expect(report.targetId).toBe(id);
  }, 60_000);

  it("opens and fills several forms one after another, each in its own tab, and leaves LinkedIn alone", async () => {
    const a = addDraft(db, `${site}/greenhouse.html?batch=1`);
    const b = addDraft(db, `${site}/lever.html?batch=1`);
    const c = addDraft(db, "https://www.linkedin.com/jobs/view/123");
    expect(queueFills(db, [a.draft.id, b.draft.id, c.draft.id])).toEqual({ queued: 2, linkedIn: 1, busy: 0 });

    const claude = fakeClaude();
    while (await tick(db, { fill: fillHandler({ runner: claude, browser: () => connect(PORT), port: PORT }) }));
    expect(db.select().from(runs).all().map((r) => r.status)).toEqual(["done", "done"]);
    expect(claude).toHaveBeenCalledTimes(2);
    expect(latestFill(db, a.job.id)!.url).toMatch(/greenhouse\.html\?batch=1$/);
    expect(latestFill(db, b.job.id)!.url).toMatch(/lever\.html\?batch=1$/);
    expect(latestFill(db, c.job.id)).toBeUndefined();

    const tabs = browser.contexts()[0].pages();
    expect(tabs.filter((p) => p.url().endsWith("batch=1"))).toHaveLength(2);
    expect(tabs.some((p) => p.url().includes("linkedin"))).toBe(false);
    const lever = tabs.find((p) => p.url().endsWith("lever.html?batch=1"))!;
    expect(await lever.evaluate(() => (document.getElementById("name") as HTMLInputElement).value)).toBe("Test Person");
  }, 90_000);

  it("fills nothing on a sign-in page, and asks no Claude", async () => {
    const { run, report, claude } = await fill("login.html");
    expect(run.summary).toBe("A sign-in page: nothing filled. Sign in yourself, then fill again");
    expect(report.note).toMatch(/sign in or create an account/);
    expect(claude).not.toHaveBeenCalled();
  }, 60_000);

  it("lets go of the browser when a fill ends, however it ends, and the filled tab stays as it is", async () => {
    const made: Browser[] = [];
    const own = async () => {
      const connection = await connect(PORT);
      made.push(connection);
      return connection;
    };
    const handlers = { fill: fillHandler({ runner: fakeClaude(), browser: own, port: PORT }) };
    const { draft } = addDraft(db, `${site}/lever.html?letgo=1`);

    queueRun(db, "fill", { draftId: draft.id, open: true });
    await tick(db, handlers);
    expect(made[0].isConnected()).toBe(false);
    const tab = browser.contexts()[0].pages().find((p) => p.url().endsWith("letgo=1"))!;
    expect(await tab.evaluate(() => (document.getElementById("name") as HTMLInputElement).value)).toBe("Test Person");

    const failed = queueRun(db, "fill", { draftId: draft.id, targetId: "a tab that was closed" });
    await tick(db, handlers);
    expect(db.select().from(runs).where(eq(runs.id, failed)).get()).toMatchObject({ error: "That form's tab was closed. Open the form again." });
    expect(made).toHaveLength(2);
    expect(made[1].isConnected()).toBe(false);
  }, 60_000);

  it("leaves the browser open when the app's connection ends", async () => {
    const other = await connect(PORT);
    await other.close();
    const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    expect(res.ok).toBe(true);
  }, 30_000);
});
