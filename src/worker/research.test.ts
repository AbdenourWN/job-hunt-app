import { testCandidate } from "@/candidate/fakes";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { getCompany, unresearched } from "@/db/companies";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { AUTO_TASKS, setSetting } from "@/db/settings";
import { queueRun } from "@/db/runs";
import { claudeCalls, companies, jobs, notifications, runs } from "@/db/schema";
import { tick } from "./loop";
import { researchHandler } from "./research";

let db: AppDb;
let dir: string;

const PAGES: Record<string, string | object> = {
  "https://acme.example/": `<h1>Acme builds payment software</h1><a href="/about">About</a><a href="https://boards.greenhouse.io/acme">Careers</a>`,
  "https://acme.example/about": `<p>Acme helps shops take payments. We sponsor visas for engineers.</p>`,
  "https://boards.greenhouse.io/acme": `<p>Open roles</p>`,
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs": { jobs: [{ title: "Graduate Software Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", location: { name: "Amsterdam" } }] },
  "https://globex.example/": `<p>Globex: logistics and warehousing</p>`,
};

const fetcher = (async (input: URL | string) => {
  const body = PAGES[input.toString()];
  return body === undefined ? new Response("", { status: 404 }) : new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
}) as typeof fetch;

/** A fake Claude: names Globex's site when asked for websites, and researches every company it is shown. */
const fakeClaude = () =>
  vi.fn<ClaudeRunner>(async (args, prompt) => {
    const domains = args.join(" ").includes("official website");
    const numbers = [...prompt.matchAll(/^\[(\d+)\] ([^,\n(]+)/gm)].map((m) => ({ n: Number(m[1]), name: m[2].trim() }));
    const structured = domains
      ? { sites: numbers.map((x) => ({ n: x.n, domain: x.name === "Globex" ? "https://www.globex.example/" : null })) }
      : { companies: numbers.map((x) => ({ n: x.n, summary: `${x.name} does things.`, devTeam: x.name === "Acme" ? "yes" : "no", devEvidence: "From its pages", size: "startup", stack: 80, level: 70, direction: 60, reasons: ["Payments"], gaps: [] })) };
    return { json: { type: "result", subtype: "success", is_error: false, structured_output: structured, total_cost_usd: 0.01, usage: {} }, output: "", code: 0, durationMs: 1000 };
  });

function company(name: string, extra: Partial<typeof companies.$inferInsert> = {}) {
  return db.insert(companies).values({ country: "nl", name, key: name.toLowerCase(), source: "register", ...extra }).returning({ id: companies.id }).get().id;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "jobPrefs", testCandidate);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer.", "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("researching companies", () => {
  it("reads each site for free, and pays only for the ones that show a sign of your field", async () => {
    const acme = company("Acme", { website: "acme.example", websiteChecked: true });
    const globex = company("Globex");
    const initech = company("Initech");
    const claude = fakeClaude();
    queueRun(db, "research", { companyIds: [acme, globex, initech] });
    await tick(db, { research: researchHandler({ runner: claude, fetcher, gapMs: 0 }) });

    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "1 researched, 2 not paid for: no sign of your field on their sites. What people say queued for 1 company with developers" });
    // One websites request (Globex and Initech had no lead), one research request.
    expect(db.select({ purpose: claudeCalls.purpose }).from(claudeCalls).all()).toEqual([{ purpose: "company-domains" }, { purpose: "company-research" }]);
    expect(getCompany(db, acme)).toMatchObject({
      stage: "researched",
      summary: "Acme does things.",
      devTeam: "yes",
      board: "greenhouse:acme",
      roleCount: 1,
      roles: [{ title: "Graduate Software Engineer", url: "https://boards.greenhouse.io/acme/jobs/1", location: "Amsterdam" }],
      sponsor: "likely",
      sponsorEvidence: { quote: "We sponsor visas for engineers.", url: "https://acme.example/about" },
      size: "startup",
      fit: { score: 70, stack: 80, level: 70, direction: 60 },
    });
    expect(claude.mock.calls[1][1]).toContain("Research these 1 companies.");
    expect(getCompany(db, globex)).toMatchObject({ website: "globex.example", websiteChecked: true, stage: "found", researchedAt: null, researchNote: expect.stringContaining("Nothing on its pages says it hires in software development") });
    expect(getCompany(db, initech)).toMatchObject({ website: null, researchedAt: null, researchNote: "No page of its own to read. No website known: paste it on the company page" });
    // They wait for you to ask: Research on the list leaves them out.
    expect(getCompany(db, globex)!.siteReadAt).not.toBeNull();
    expect(unresearched(db, null)).toEqual([]);
    expect(db.select().from(notifications).get()).toMatchObject({ kind: "companies", title: "1 company researched" });
    // What people say follows for the one with developers only.
    expect(db.select().from(runs).all()[1]).toMatchObject({ kind: "opinions", status: "queued", params: { companyIds: [acme], auto: true } });
  });

  it("researches a company without a sign of your field when you ask for it, or when you have a job from it", async () => {
    const globex = company("Globex", { website: "globex.example", websiteChecked: true });
    queueRun(db, "research", { companyIds: [globex], anyway: true });
    await tick(db, { research: researchHandler({ runner: fakeClaude(), fetcher, gapMs: 0 }) });
    expect(getCompany(db, globex)).toMatchObject({ summary: "Globex does things.", devTeam: "no" });

    const other = company("Globex Two", { country: "es", key: "globex two", website: "globex.example", websiteChecked: true });
    db.insert(jobs).values({ key: "g", source: "web", sourceId: "g", url: "https://jobs.example.com/1", title: "Backend Engineer", company: "Globex Two", countries: ["es"] }).run();
    queueRun(db, "research", { companyIds: [other] });
    await tick(db, { research: researchHandler({ runner: fakeClaude(), fetcher, gapMs: 0 }) });
    expect(getCompany(db, other)!.researchedAt).not.toBeNull();
  });

  it("queues no What people say while it is off", async () => {
    setSetting(db, "autoTasks", { opinions: false });
    const acme = company("Acme", { website: "acme.example", websiteChecked: true });
    queueRun(db, "research", { companyIds: [acme] });
    await tick(db, { research: researchHandler({ runner: fakeClaude(), fetcher, gapMs: 0 }) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "1 researched" });
    expect(db.select().from(runs).all()).toHaveLength(1);
  });

  it("keeps a company's stage when you already moved it, and its register status", async () => {
    const id = company("Acme", { website: "acme.example", websiteChecked: true, stage: "contacted", sponsor: "register" });
    queueRun(db, "research", { companyIds: [id] });
    await tick(db, { research: researchHandler({ runner: fakeClaude(), fetcher, gapMs: 0 }) });
    expect(db.select().from(companies).where(eq(companies.id, id)).get()).toMatchObject({ stage: "contacted", sponsor: "register" });
  });

  it("carries on without paying twice for a company already researched since the run was queued", async () => {
    const id = company("Acme", { website: "acme.example", websiteChecked: true });
    const claude = fakeClaude();
    queueRun(db, "research", { companyIds: [id] });
    db.update(companies).set({ researchedAt: new Date(Date.now() + 60_000).toISOString() }).where(eq(companies.id, id)).run();
    await tick(db, { research: researchHandler({ runner: claude, fetcher, gapMs: 0 }) });
    expect(claude).not.toHaveBeenCalled();
    expect(db.select().from(runs).get()?.summary).toBe("No companies to research");
  });
});
