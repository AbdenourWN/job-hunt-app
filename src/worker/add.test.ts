import { testCandidate } from "@/candidate/fakes";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { dropByYou, saveFound } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { jobs, runs } from "@/db/schema";
import { Pacer } from "@/lib/pacer";
import { setSetting } from "@/db/settings";
import { europeLists, fakeFetch, freehireJob, html, linkedInPosting } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { jobApi, linkedInJobId, parseJobPage } from "@/sources/web";
import { addHandler } from "./add";
import { tick } from "./loop";

let db: AppDb;
let dir: string;

/** A fake fit check: one job, with these scores and deal-breaker. */
const fakeClaude = (dealBreaker: string | null = null) =>
  vi.fn<ClaudeRunner>(async () => ({
    json: {
      type: "result",
      subtype: "success",
      is_error: false,
      structured_output: { jobs: [{ n: 1, skills: 80, level: 80, direction: 80, dealBreaker, reasons: ["Python matches"], gaps: [] }] },
      total_cost_usd: 0.01,
      usage: { input_tokens: 2000, output_tokens: 200 },
    },
    output: "",
    code: 0,
    durationMs: 5_000,
  }));

const POSTING = "We are hiring a junior backend engineer to build APIs with Python and FastAPI. You know SQL and Docker. Two days a week in our office.";

/** A company job page with its schema.org job data, the way Greenhouse and Lever pages carry it. */
const jobPage = (over: Record<string, unknown> = {}) => `<html><head>
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Junior Backend Engineer",
    hiringOrganization: { "@type": "Organization", name: "Acme" },
    jobLocation: { "@type": "Place", address: { addressLocality: "Lisbon", addressCountry: "PT" } },
    datePosted: "2026-10-30",
    employmentType: "FULL_TIME",
    description: `&lt;p&gt;${POSTING}&lt;/p&gt;`,
    ...over,
  })}</script></head><body>Apply</body></html>`;

async function add(params: Record<string, unknown>, fetcher: typeof fetch, claude = fakeClaude(), closed: { why: string } | null = null) {
  const id = queueRun(db, "add", params);
  await tick(db, { add: addHandler({ fetcher, linkedInPacer: new Pacer(0), linkedInWaits: [], runner: claude, draftsClosed: async () => closed }) });
  return db.select().from(runs).where(eq(runs.id, id)).get()!;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "jobPrefs", testCandidate);
  setSetting(db, "locationLists", europeLists);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer.", "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("reading a pasted link", () => {
  it("finds LinkedIn's job id in its link shapes", () => {
    expect(linkedInJobId("https://www.linkedin.com/jobs/view/4012345678/?refId=x")).toBe("4012345678");
    expect(linkedInJobId("https://www.linkedin.com/jobs/view/junior-backend-engineer-at-acme-4012345678")).toBe("4012345678");
    expect(linkedInJobId("https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678")).toBe("4012345678");
    expect(linkedInJobId("https://boards.greenhouse.io/acme/jobs/123")).toBeNull();
  });

  it("reads a page's schema.org job data, even inside an @graph and escaped once more", () => {
    const job = parseJobPage(`<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "WebPage" }, JSON.parse(jobPage().match(/>(\{.*\})</)![1])] })}</script>`, "https://jobs.example.com/acme/1?utm_source=x");
    expect(job).toMatchObject({
      source: "web",
      url: "https://jobs.example.com/acme/1",
      title: "Junior Backend Engineer",
      company: "Acme",
      location: "Lisbon",
      countries: ["pt"],
      postedAt: "2026-10-30T00:00:00.000Z",
      description: POSTING,
      details: { employmentType: "full time" },
    });
    expect(parseJobPage("<html><body>No data</body></html>", "https://x.example")).toBeNull();
    expect(parseJobPage(jobPage({ jobLocationType: "TELECOMMUTE", jobLocation: undefined }), "https://x.example")).toMatchObject({ workMode: "remote", location: "Remote" });
  });
});

describe("reading Greenhouse and SmartRecruiters from their public job APIs", () => {
  it("asks the API behind the link, and reads its answer", async () => {
    const gh = jobApi("https://job-boards.greenhouse.io/acme/jobs/8011718003?gh_src=x")!;
    expect(gh.api).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs/8011718003");
    expect(gh.read({ title: "Software Engineer I", company_name: "Acme", location: { name: "London" }, first_published: "2026-10-12T04:43:12-04:00", content: `&lt;p&gt;${POSTING}&lt;/p&gt;` })).toMatchObject({
      title: "Software Engineer I",
      company: "Acme",
      location: "London",
      countries: ["gb"],
      postedAt: "2026-10-12T08:43:12.000Z",
      description: POSTING,
    });

    const sr = jobApi("https://jobs.smartrecruiters.com/AcmeCo/744000158034582-junior-engineer")!;
    expect(sr.api).toBe("https://api.smartrecruiters.com/v1/companies/AcmeCo/postings/744000158034582");
    expect(
      sr.read({
        name: "Junior Engineer",
        company: { name: "Acme Co" },
        location: { city: "Budapest", country: "hu", hybrid: true, fullLocation: "Budapest, , Hungary" },
        releasedDate: "2026-10-27T12:40:54.690Z",
        typeOfEmployment: { label: "Full-time" },
        jobAd: { sections: { jobDescription: { title: "Job description", text: `<p>${POSTING}</p>` } } },
      }),
    ).toMatchObject({ title: "Junior Engineer", company: "Acme Co", location: "Budapest, Hungary", countries: ["hu"], workMode: "hybrid", description: `Job description\n${POSTING}`, details: { employmentType: "Full-time" } });

    expect(jobApi("https://jobs.lever.co/acme/123")).toBeNull();
  });
});

describe("the add run", () => {
  it("scores the job and stops there when drafts lack some setup", async () => {
    const { fetcher } = fakeFetch([["jobs.example.com", html(jobPage())]]);
    const run = await add({ url: "https://jobs.example.com/acme/1" }, fetcher, fakeClaude(), { why: "Tectonic isn't here." });
    expect(run).toMatchObject({ status: "done", summary: "Scored 80. Not drafted: drafts need some setup. Tectonic isn't here." });
    expect(db.select().from(runs).all().map((r) => r.kind)).toEqual(["add"]);
  });

  it("reads the page, saves the job as kept, checks it, scores it and queues its draft", async () => {
    const { fetcher, asked } = fakeFetch([["jobs.example.com", html(jobPage())]]);
    const claude = fakeClaude();
    const run = await add({ url: "https://jobs.example.com/acme/1" }, fetcher, claude);

    expect(run).toMatchObject({ status: "done", summary: "Scored 80. Drafting it now", params: { url: "https://jobs.example.com/acme/1", jobId: 1 } });
    expect(asked).toEqual(["https://jobs.example.com/acme/1"]);
    expect(claude).toHaveBeenCalledOnce();
    expect(db.select().from(jobs).get()).toMatchObject({ source: "web", stage: "scored", keptByYou: true, checkedAt: expect.any(String), fit: { score: 80 } });
    expect(db.select().from(runs).where(eq(runs.kind, "draft")).get()).toMatchObject({ status: "queued", params: { jobIds: [1] } });
  });

  it("stops before the draft when a check would have dropped the job, and keeps it", async () => {
    const { fetcher } = fakeFetch([["jobs.example.com", html(jobPage({ title: "Senior Backend Engineer" }))]]);
    const run = await add({ url: "https://jobs.example.com/acme/2" }, fetcher);
    expect(run.summary).toBe("Scored 80. Not drafted: Senior title. Draft it anyway if you still want it");
    expect(db.select().from(jobs).get()).toMatchObject({ stage: "scored", droppedBy: null });
    expect(db.select().from(runs).where(eq(runs.kind, "draft")).get()).toBeUndefined();
  });

  it("reads a LinkedIn link from LinkedIn's public page", async () => {
    const { fetcher, asked } = fakeFetch([["jobPosting/4012345678", html(linkedInPosting(`<p>${POSTING}</p>`))]]);
    const run = await add({ url: "https://www.linkedin.com/jobs/view/4012345678/?trk=x" }, fetcher);
    expect(run.status).toBe("done");
    expect(asked).toEqual(["https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/4012345678"]);
    expect(db.select().from(jobs).get()).toMatchObject({ source: "linkedin", sourceId: "4012345678", url: "https://www.linkedin.com/jobs/view/4012345678", title: "Software Engineer", company: "Acme", location: "Berlin, Germany" });
  });

  it("takes a job already known from its link without asking the site, and brings it back if you dropped it", async () => {
    saveFound(db, toFoundJob(freehireJob({ url: "https://jobs.example.com/acme/3" })), null);
    dropByYou(db, 1, "Not interested");
    const { fetcher, asked } = fakeFetch([]);
    const run = await add({ url: "https://jobs.example.com/acme/3" }, fetcher);
    expect(asked).toEqual([]);
    expect(run.params).toMatchObject({ jobId: 1 });
    expect(db.select().from(jobs).all()).toHaveLength(1);
    expect(db.select().from(jobs).get()).toMatchObject({ keptByYou: true, droppedBy: null, stage: "scored" });
  });

  it("fails with what to do when the site turns the app away, and takes the text you paste instead", async () => {
    const { fetcher } = fakeFetch([["jobs.example.com", html("Forbidden", 403)]]);
    const failed = await add({ url: "https://jobs.example.com/acme/4" }, fetcher);
    expect(failed).toMatchObject({ status: "failed", error: "The site turned the app away (status 403). The app doesn't get around that: paste the posting text instead." });
    expect(db.select().from(jobs).all()).toHaveLength(0);

    const pasted = await add({ url: "https://jobs.example.com/acme/4", title: "Junior Backend Engineer", company: "Acme", location: "Lisbon, Portugal", text: POSTING }, fetcher);
    expect(pasted.status).toBe("done");
    expect(db.select().from(jobs).get()).toMatchObject({ source: "web", title: "Junior Backend Engineer", countries: ["pt"], description: POSTING, keptByYou: true });
  });
});
