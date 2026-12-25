import { beforeEach, describe, expect, it } from "vitest";
import { costByDay, weekSummary } from "./activity";
import { applyMigrations, openDb, type AppDb } from "./client";
import { listAnswers, putAnswer } from "./drafts";
import { droppedJobs } from "./dropped";
import { claudeCalls, jobs, type CheckResult, type DroppedBy } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

function dropped(title: string, droppedBy: DroppedBy, dropReason: string, checks: CheckResult[] = []) {
  db.insert(jobs).values({ key: `acme|${title}|pt`, source: "freehire", sourceId: title, url: `https://example.com/${title}`, title, company: "Acme", stage: "dropped", droppedBy, dropReason, checks }).run();
}

describe("the Dropped page", () => {
  it("groups the reasons, keeps the evidence, and filters by who and why", () => {
    dropped("Lisbon role", "check", "Posting written in Portuguese", [{ rule: "posting-language", effect: "drop", label: "Posting written in Portuguese", evidence: "Procuramos um engenheiro" }]);
    dropped("Rome role", "check", "Posting written in Italian", [{ rule: "posting-language", effect: "drop", label: "Posting written in Italian", evidence: "Cerchiamo" }]);
    dropped("Java role", "you", "Wrong stack: all Java");
    dropped("Copy", "duplicate", 'Same job as "Lisbon role" (#1)');

    const all = droppedJobs(db, {});
    expect(all.ids).toHaveLength(4);
    expect(all.by).toEqual({ check: 2, you: 1, duplicate: 1 });
    expect(all.groups).toEqual([
      { why: "check:posting-language", label: "Posting in another language", n: 2 },
      { why: "duplicate", label: "Same job as another", n: 1 },
      { why: "you:Wrong stack", label: "You: Wrong stack", n: 1 },
    ]);
    expect(all.rows.find((r) => r.title === "Lisbon role")).toMatchObject({ evidence: "Procuramos um engenheiro" });
    expect(all.rows.find((r) => r.title === "Copy")).toMatchObject({ sameAs: 1 });

    expect(droppedJobs(db, { why: "check:posting-language" }).rows.map((r) => r.title)).toEqual(["Rome role", "Lisbon role"]);
    expect(droppedJobs(db, { by: "you" }).rows.map((r) => r.title)).toEqual(["Java role"]);
    expect(droppedJobs(db, { q: "rome" }).rows.map((r) => r.title)).toEqual(["Rome role"]);
  });
});

describe("the Activity page", () => {
  it("adds up Claude's cost per local day and purpose, with empty days at 0", () => {
    const now = new Date(2026, 10, 2, 15, 0);
    const call = (at: Date, purpose: string, costUsd: number) =>
      db.insert(claudeCalls).values({ purpose, model: "test", startedAt: at.toISOString(), durationMs: 1000, costUsd, ok: true }).run();
    call(new Date(2026, 10, 2, 9, 0), "draft", 0.05);
    call(new Date(2026, 10, 2, 10, 0), "draft", 0.04);
    call(new Date(2026, 10, 2, 11, 0), "fit", 0.02);
    call(new Date(2026, 9, 31, 23, 30), "measure", 0.3);
    call(new Date(2026, 9, 1, 12, 0), "fit", 9);

    const days = costByDay(db, 3, now);
    expect(days.map((d) => d.day)).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(days[0]).toMatchObject({ other: 0.3, requests: 1 });
    expect(days[1]).toMatchObject({ draft: 0, fit: 0, other: 0, requests: 0 });
    expect(days[2].draft).toBeCloseTo(0.09);
    expect(days[2]).toMatchObject({ fit: 0.02, requests: 3 });

    const week = weekSummary(db, now);
    expect(week.requests).toBe(4);
    expect(week.perDraft).toBeCloseTo(0.045);
    expect(week.perFit).toBeCloseTo(0.02);
  });
});

describe("saved answers in Settings", () => {
  it("are added and changed, but never two for one question", () => {
    expect(putAnswer(db, { question: "When can you start?", answer: "Now." })).toBe(true);
    expect(putAnswer(db, { question: "Do you need a visa?", answer: "Yes." })).toBe(true);
    const [first, second] = listAnswers(db);
    expect(putAnswer(db, { id: first.id, question: "When can you start?", answer: "In two weeks." })).toBe(true);
    expect(putAnswer(db, { id: second.id, question: "When can you start?", answer: "Clash" })).toBe(false);
    expect(putAnswer(db, { question: "Do you need a visa?", answer: "Clash" })).toBe(false);
    expect(listAnswers(db).map((a) => `${a.question} ${a.answer}`)).toEqual(["When can you start? In two weeks.", "Do you need a visa? Yes."]);
  });
});
