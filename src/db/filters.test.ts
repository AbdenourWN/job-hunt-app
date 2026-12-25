import { beforeEach, describe, expect, it } from "vitest";
import { callChoices, countCalls, countRuns, latestCalls, latestRuns, runKinds } from "./activity";
import { filterApplications, type Application } from "./applications";
import { applyMigrations, openDb, type AppDb } from "./client";
import { filterReview, findAnswers, formState, type Answer, type ReviewItem } from "./drafts";
import { droppedJobs } from "./dropped";
import type { Fill } from "./fills";
import { inboxJobs } from "./inbox";
import type { Job } from "./jobs";
import { listNotifications, notify } from "./notifications";
import { finishRun, queueRun, takeNextRun } from "./runs";
import { claudeCalls, jobs } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

function addJob(title: string, over: Partial<typeof jobs.$inferInsert> = {}) {
  return db
    .insert(jobs)
    .values({ key: title, source: "freehire", sourceId: title, url: `https://example.com/${title}`, title, company: "Acme", stage: "new", ...over })
    .returning({ id: jobs.id })
    .get().id;
}

const fill = (colours: ("green" | "amber" | "red")[]) => ({ fields: colours.map((colour) => ({ label: "x", kind: "text", required: false, value: "x", colour, note: "" })) }) as unknown as Fill;
const item = (id: number, title: string, over: { countries?: string[]; flags?: number; sentAt?: string; url?: string; company?: string } = {}): ReviewItem =>
  ({
    job: { id, title, company: "Acme Ltd", countries: over.countries ?? [], sentAt: over.sentAt ?? null, url: over.url ?? `https://example.com/${id}` } as Job,
    draft: { letter: { company: over.company ?? "Acme" }, flags: Array.from({ length: over.flags ?? 0 }, () => ({ check: "writing", label: "x", evidence: null })) },
  }) as ReviewItem;

describe("the Inbox", () => {
  it("filters by where a job was found, and offers the sources it has", () => {
    addJob("Backend");
    addJob("Frontend", { source: "linkedin" });
    expect(inboxJobs(db, { source: "linkedin" }, 70).waiting.map((j) => j.title)).toEqual(["Frontend"]);
    expect(inboxJobs(db, { source: "linkedin" }, 70).sources).toEqual(["freehire", "linkedin"]);
  });
});

describe("Dropped", () => {
  it("filters by country, offers the countries it has, and says when each job was found", () => {
    addJob("Berlin role", { stage: "dropped", droppedBy: "you", dropReason: "Not interested", countries: ["de"] });
    addJob("Madrid role", { stage: "dropped", droppedBy: "you", dropReason: "Not interested", countries: ["es"] });
    expect(droppedJobs(db, { country: "es" }).rows.map((j) => j.title)).toEqual(["Madrid role"]);
    expect(droppedJobs(db, { country: "es" }).countries).toEqual(["de", "es"]);
    expect(droppedJobs(db, {}).rows[0].foundAt).toEqual(expect.any(String));
  });
});

describe("Review", () => {
  const fills = new Map<number, Fill>([
    [2, fill(["green", "red"])],
    [3, fill(["green", "amber"])],
    [4, fill([])],
  ]);
  const items = [item(1, "Backend", { countries: ["nl"], flags: 2 }), item(2, "Frontend", { countries: ["es"] }), item(3, "Python", { countries: ["nl"] }), item(4, "Java"), item(5, "Go", { url: "https://www.linkedin.com/jobs/view/5" })];
  const titles = (filters: Parameters<typeof filterReview>[1], from = items) => filterReview(from, filters, fills).map((i) => i.job.title);

  it("says how a form stands: to reach from LinkedIn, not filled yet, left with something for you, or all filled", () => {
    expect(formState(true, undefined)).toBe("linkedin");
    // Still on the posting: nothing there to fill. Once the company's form is filled, it counts like any other.
    expect(formState(true, fill([]))).toBe("linkedin");
    expect(formState(true, fill(["green", "red"]))).toBe("left");
    expect(formState(true, fill(["green"]))).toBe("filled");
    expect(formState(false, undefined)).toBe("none");
    expect(formState(false, fill(["green", "red"]))).toBe("left");
    expect(formState(false, fill(["green", "amber"]))).toBe("filled");
    // A page with no form, or a sign-in page, still waits for you.
    expect(formState(false, fill([]))).toBe("left");
  });

  it("filters by words, country, flags and the form", () => {
    expect(titles({ q: "PYTH" })).toEqual(["Python"]);
    expect(titles({ q: "acme ltd frontend" })).toEqual(["Frontend"]);
    expect(titles({ country: "nl" })).toEqual(["Backend", "Python"]);
    expect(titles({ flags: "some" })).toEqual(["Backend"]);
    expect(titles({ flags: "none" })).toEqual(["Frontend", "Python", "Java", "Go"]);
    expect(titles({ form: "none" })).toEqual(["Backend"]);
    expect(titles({ form: "left" })).toEqual(["Frontend", "Java"]);
    expect(titles({ form: "filled" })).toEqual(["Python"]);
    expect(titles({ form: "linkedin" })).toEqual(["Go"]);
  });

  it("doesn't filter sent drafts by their form: its state is about drafts still to send", () => {
    expect(titles({ form: "filled" }, [item(6, "Sent one", { sentAt: "2026-11-01T00:00:00.000Z" })])).toEqual(["Sent one"]);
  });
});

describe("Applications", () => {
  const app = (title: string, over: Partial<Application> = {}) => ({ job: { title, company: "Acme" } as Job, draft: { letter: { company: "Acme Labs" } }, stage: "sent", pending: [], quiet: false, ...over }) as unknown as Application;
  const list = [app("Backend"), app("Frontend", { stage: "interview" }), app("Python", { pending: [{ id: 1 }] as unknown as Application["pending"] }), app("Java", { quiet: true })];
  const titles = (filters: Parameters<typeof filterApplications>[1]) => filterApplications(list, filters).map((a) => a.job.title);

  it("filter by words, stage, and what they need from you", () => {
    expect(titles({ q: "front" })).toEqual(["Frontend"]);
    expect(titles({ q: "labs java" })).toEqual(["Java"]);
    expect(titles({ stage: "interview" })).toEqual(["Frontend"]);
    expect(titles({ needs: "mail" })).toEqual(["Python"]);
    expect(titles({ needs: "quiet" })).toEqual(["Java"]);
    expect(titles({})).toHaveLength(4);
  });
});

describe("Activity", () => {
  it("filters and sorts the runs, blanks last", () => {
    const run = (kind: string, status: "done" | "failed") => {
      const id = queueRun(db, kind);
      takeNextRun(db);
      finishRun(db, id, status, "x");
      return id;
    };
    const [collect, fit] = [run("collect", "done"), run("fit", "failed")];
    const waiting = queueRun(db, "draft");
    expect(runKinds(db)).toEqual(["collect", "draft", "fit"]);
    expect(latestRuns(db, 25, 0, { status: "failed" }).map((r) => r.id)).toEqual([fit]);
    expect(latestRuns(db, 25, 0, { kind: "collect" }).map((r) => r.id)).toEqual([collect]);
    expect(countRuns(db, { kind: "collect" })).toBe(1);
    expect(latestRuns(db, 25, 0, {}, { key: "run", dir: "asc" }).map((r) => r.kind)).toEqual(["collect", "draft", "fit"]);
    expect(latestRuns(db, 25, 0, {}, { key: "run", dir: "desc" }).map((r) => r.kind)).toEqual(["fit", "draft", "collect"]);
    // Not finished: it took no time yet, so it goes last either way.
    expect(latestRuns(db, 25, 0, {}, { key: "took", dir: "asc" }).at(-1)?.id).toBe(waiting);
    expect(latestRuns(db, 25, 0, {}, { key: "took", dir: "desc" }).at(-1)?.id).toBe(waiting);
    // A column it doesn't know falls back on the newest.
    expect(latestRuns(db, 25, 0, {}, { key: "nothing", dir: "desc" })[0].id).toBe(waiting);
  });

  it("filters and sorts the Claude requests", () => {
    const call = (purpose: string, model: string, costUsd: number, ok = true) => db.insert(claudeCalls).values({ purpose, model, startedAt: "2026-11-01T00:00:00.000Z", durationMs: 1000, costUsd, ok }).run();
    call("fit", "claude-sonnet-4-6", 0.1);
    call("draft", "claude-sonnet-4-6", 0.3);
    call("fit", "claude-haiku-5-5", 0.2, false);
    expect(callChoices(db)).toEqual({ purposes: ["draft", "fit"], models: ["claude-haiku-5-5", "claude-sonnet-4-6"] });
    expect(latestCalls(db, 25, 0, { purpose: "fit" }).map((c) => c.costUsd)).toEqual([0.2, 0.1]);
    expect(latestCalls(db, 25, 0, { model: "claude-haiku-5-5" }).map((c) => c.costUsd)).toEqual([0.2]);
    expect(latestCalls(db, 25, 0, { ok: false }).map((c) => c.costUsd)).toEqual([0.2]);
    expect(countCalls(db, { ok: true })).toBe(2);
    expect(latestCalls(db, 25, 0, {}, { key: "cost", dir: "desc" }).map((c) => c.costUsd)).toEqual([0.3, 0.2, 0.1]);
    expect(latestCalls(db, 25, 0, {}, { key: "cost", dir: "asc" }).map((c) => c.costUsd)).toEqual([0.1, 0.2, 0.3]);
  });
});

describe("Notifications", () => {
  it("sort by when or by what", () => {
    for (const title of ["beta", "Alpha", "gamma"]) notify(db, { kind: "jobs", title, href: "/" });
    expect(listNotifications(db, 25, 0).map((n) => n.title)).toEqual(["gamma", "Alpha", "beta"]);
    expect(listNotifications(db, 25, 0, {}, { key: "when", dir: "asc" }).map((n) => n.title)).toEqual(["beta", "Alpha", "gamma"]);
    expect(listNotifications(db, 25, 0, {}, { key: "what", dir: "asc" }).map((n) => n.title)).toEqual(["Alpha", "beta", "gamma"]);
    expect(listNotifications(db, 25, 0, {}, { key: "what", dir: "desc" }).map((n) => n.title)).toEqual(["gamma", "beta", "Alpha"]);
  });
});

describe("saved answers", () => {
  it("are found by words in the question or the answer", () => {
    const answers = [{ question: "When can you start?", answer: "In two weeks." }, { question: "Salary expectations?", answer: "Negotiable." }] as Answer[];
    expect(findAnswers(answers, "WEEKS").map((a) => a.question)).toEqual(["When can you start?"]);
    expect(findAnswers(answers, "salary negotiable").map((a) => a.question)).toEqual(["Salary expectations?"]);
    expect(findAnswers(answers, "")).toHaveLength(2);
  });
});
