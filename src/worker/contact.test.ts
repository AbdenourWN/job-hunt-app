import { testCandidate } from "@/candidate/fakes";
import { setSetting } from "@/db/settings";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import type { ContactAnswer } from "@/contacts/prompt";
import { acceptSuggestion, addStep } from "@/db/applications";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { contactsOf } from "@/db/contacts";
import { markSent } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { claudeCalls, companies, contacts, emails, jobs, notifications, runs } from "@/db/schema";
import { fakeFetch, html, json } from "@/sources/fakes";
import { contactHandler } from "./contact";
import { tick } from "./loop";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "jobPrefs", testCandidate);
});

/** A job you drafted; sent when `sent`. */
function job(sent = true) {
  const id = db
    .insert(jobs)
    .values({ key: "acme|backend|de", source: "web", sourceId: "1", url: "https://jobs.example.com/acme/1", title: "Backend Engineer", company: "Acme", stage: "drafted", description: "Our CTO Jana Novak leads the team.", details: { companyLinkedIn: "acme" } })
    .returning({ id: jobs.id })
    .get().id;
  if (sent) markSent(db, id, true);
  return id;
}

const fakeClaude = (answer: ContactAnswer) =>
  vi.fn<ClaudeRunner>(async () => ({
    json: { type: "result", subtype: "success", is_error: false, structured_output: answer, total_cost_usd: 0.2, usage: { input_tokens: 9, output_tokens: 900 } },
    output: "",
    code: 0,
    durationMs: 90_000,
  }));

const found: ContactAnswer = {
  website: "acme.com",
  people: [
    { name: "Dana Tester", role: "Head of Talent Acquisition", kind: "recruiter", sourceUrl: "https://acme.com/careers", linkedinUrl: null, current: "yes", why: "Runs hiring" },
    { name: "Kai Example", role: "ML Engineer", kind: "team member", sourceUrl: "https://old.example.com/kai", linkedinUrl: null, current: "unclear", why: "On the team" },
  ],
  publishedEmails: [],
  notes: "Found the recruiters on the careers page.",
};

const web = () =>
  fakeFetch([
    ["acme.com/careers", html("<p>Your recruiters: Dana Tester</p>")],
    ["https://acme.com/", html("<h1>Acme</h1>")],
  ]);

describe("the contact run", () => {
  it("asks Claude with web search alone, keeps who the checks confirm, and tells you", async () => {
    const id = job();
    const claude = fakeClaude(found);
    const { fetcher, asked } = web();
    const run = queueRun(db, "contact", { jobId: id });

    await tick(db, { contact: contactHandler({ runner: claude, fetcher, gapMs: 0 }) });

    const [args, prompt] = claude.mock.calls[0];
    expect(args[args.indexOf("--tools") + 1]).toBe("WebSearch");
    expect(prompt).toContain("linkedin.com/company/acme");
    expect(prompt).toContain("Our CTO Jana Novak");
    expect(asked.some((u) => u.includes("linkedin.com"))).toBe(false);

    const saved = contactsOf(db, id)!;
    expect(saved.people).toEqual([expect.objectContaining({ name: "Dana Tester", check: "page", kind: "recruiter" })]);
    expect(saved.search).toMatchObject({ website: "acme.com", websiteChecked: true, runId: run, notes: "Found the recruiters on the careers page." });
    expect(saved.search.thrown).toEqual([{ what: "Kai Example", why: "the page no longer exists, so nothing confirms them" }]);

    expect(db.select().from(runs).where(eq(runs.id, run)).get()).toMatchObject({ status: "done", summary: "1 person found: Dana Tester. 1 thrown out by the checks" });
    expect(db.select().from(claudeCalls).get()).toMatchObject({ purpose: "contact", ok: true });
    expect(db.select().from(notifications).get()).toMatchObject({ kind: "contacts", title: "1 person to write to at Acme", href: `/jobs/${id}#contacts` });
  });

  it("replaces the last search, and a rejection deletes the people found", async () => {
    const id = job();
    const { fetcher } = web();
    const handlers = { contact: contactHandler({ runner: fakeClaude(found), fetcher, gapMs: 0 }) };
    queueRun(db, "contact", { jobId: id });
    await tick(db, handlers);
    queueRun(db, "contact", { jobId: id });
    await tick(db, handlers);
    expect(db.select().from(contacts).all()).toHaveLength(1);

    addStep(db, id, { stage: "rejected", note: null, day: null });
    expect(contactsOf(db, id)).toBeNull();
    expect(db.select().from(contacts).all()).toEqual([]);

    queueRun(db, "contact", { jobId: id });
    await tick(db, handlers);
    expect(db.select().from(runs).orderBy(runs.id).all().at(-1)).toMatchObject({ status: "failed", error: "That application was rejected: there's nobody to write to about it." });
  });

  it("deletes the people found when you accept Gmail's rejection too", async () => {
    const id = job();
    const { fetcher } = web();
    queueRun(db, "contact", { jobId: id });
    await tick(db, { contact: contactHandler({ runner: fakeClaude(found), fetcher, gapMs: 0 }) });
    const email = db.insert(emails).values({ gmailId: "g1", jobId: id, from: "Acme <jobs@acme.com>", subject: "Your application", receivedAt: "2026-11-06T10:00:00.000Z", kind: "rejected", status: "pending" }).returning({ id: emails.id }).get().id;

    acceptSuggestion(db, email);
    expect(contactsOf(db, id)).toBeNull();
  });

  it("refuses a job you didn't send, and asks Claude nothing", async () => {
    const id = job(false);
    const claude = fakeClaude(found);
    queueRun(db, "contact", { jobId: id });
    await tick(db, { contact: contactHandler({ runner: claude, gapMs: 0 }) });
    expect(claude).not.toHaveBeenCalled();
    expect(db.select().from(runs).get()).toMatchObject({ status: "failed", error: "Only an application you sent can have a contact search." });
  });
});

describe("the contact run, like a company's people search", () => {
  it("reads the team page of the company you track, adds its GitHub members, and keeps what Claude says about people", async () => {
    const id = db
      .insert(jobs)
      .values({ key: "acme|backend|nl", source: "web", sourceId: "2", url: "https://jobs.example.com/acme/2", title: "Backend Engineer", company: "Acme", stage: "drafted", countries: ["nl"] })
      .returning({ id: jobs.id })
      .get().id;
    markSent(db, id, true);
    db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs", website: "acme.com", websiteChecked: true }).run();
    const answer: ContactAnswer = {
      website: null,
      people: [{ name: "Dana Tester", role: "CTO", kind: "hiring manager", sourceUrl: "https://acme.com/team", linkedinUrl: null, current: "yes", about: "Leads the platform team.", why: "Leads engineering" }],
      publishedEmails: [],
      notes: "",
    };
    const claude = fakeClaude(answer);
    const { fetcher } = fakeFetch([
      ["https://acme.com/team", html("<p>Dana Tester, CTO</p>")],
      ["https://acme.com/", html('<h1>Acme</h1><a href="/team">Our team</a><a href="https://github.com/acme-dev">GitHub</a>')],
      ["api.github.com/orgs/acme-dev/public_members", json([{ login: "kai" }])],
      ["api.github.com/users/kai", json({ login: "kai", name: "Kai Example", bio: "Backend, Go.", company: null, html_url: "https://github.com/kai" })],
    ]);
    queueRun(db, "contact", { jobId: id });
    await tick(db, { contact: contactHandler({ runner: claude, fetcher, gapMs: 0 }) });

    expect(claude.mock.calls[0][1]).toContain("Its website: acme.com");
    expect(claude.mock.calls[0][1]).toContain("Its team page (https://acme.com/team):");
    expect(contactsOf(db, id)!.people.map((p) => [p.name, p.check, p.about])).toEqual([
      ["Dana Tester", "page", "Leads the platform team."],
      ["Kai Example", "github", "Backend, Go."],
    ]);
  });
  it("skips GitHub when its hourly limit is spent, instead of making you wait", async () => {
    const id = job();
    db.update(jobs).set({ countries: ["nl"] }).where(eq(jobs.id, id)).run();
    db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs", website: "acme.com", websiteChecked: true }).run();
    const limited = () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000000000" } });
    const { fetcher } = fakeFetch([
      ["https://acme.com/", html('<h1>Acme</h1><a href="https://github.com/acme-dev">GitHub</a>')],
      ["api.github.com", limited],
    ]);
    queueRun(db, "contact", { jobId: id });
    await tick(db, { contact: contactHandler({ runner: fakeClaude({ ...found, website: null, people: [] }), fetcher, gapMs: 0 }) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done" });
    expect(contactsOf(db, id)!.search.notes).toContain("GitHub's hourly limit was spent: no GitHub members this time.");
  });

  it("reads GitHub after the web search finds the site the app didn't know", async () => {
    const id = job();
    const { fetcher, asked } = fakeFetch([
      ["acme.com/careers", html("<p>Your recruiters: Dana Tester</p>")],
      ["https://acme.com/", html('<h1>Acme</h1><a href="https://github.com/acme-dev">GitHub</a>')],
      ["api.github.com/orgs/acme-dev/public_members", json([{ login: "kai" }])],
      ["api.github.com/users/kai", json({ login: "kai", name: "Kai Example", bio: null, company: null, html_url: "https://github.com/kai" })],
    ]);
    queueRun(db, "contact", { jobId: id });
    const claude = fakeClaude(found);
    await tick(db, { contact: contactHandler({ runner: claude, fetcher, gapMs: 0 }) });
    // No site was known before the search: the prompt had none, and GitHub came after.
    expect(claude.mock.calls[0][1]).not.toContain("Its website:");
    expect(asked.indexOf("https://api.github.com/orgs/acme-dev/public_members?per_page=30")).toBeGreaterThan(-1);
    expect(contactsOf(db, id)!.people.map((p) => [p.name, p.check])).toEqual([
      ["Dana Tester", "page"],
      ["Kai Example", "github"],
    ]);
  });
});
