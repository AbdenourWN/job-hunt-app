import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { testCv } from "@/draft/fakes";
import { addStep } from "./applications";
import { applyMigrations, openDb, type AppDb } from "./client";
import { byLuck, likelyRange, results, standsOut, type ResultGroup } from "./results";
import { drafts, jobs, type Move } from "./schema";

let db: AppDb;
const NOW = new Date("2026-12-01T10:00:00Z");
const OLD = "2026-11-02T10:00:00.000Z";
const NEW = "2026-11-28T10:00:00.000Z";

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

let n = 0;
/** A sent job with this score, moved along these stages. */
function sent(sentAt: string, score: number | null, ...moves: Move[]) {
  const title = `Job ${++n}`;
  const fit = score === null ? null : { score, skills: score, level: score, direction: score, dealBreaker: null, reasons: [], gaps: [], model: "m", checkedAt: OLD };
  const id = db.insert(jobs).values({ key: title, source: "web", sourceId: title, url: `https://example.com/${n}`, title, company: "Acme", stage: "drafted", fit: fit as never }).returning({ id: jobs.id }).get().id;
  db.update(jobs).set({ sentAt }).where(eq(jobs.id, id)).run();
  moves.forEach((stage) => addStep(db, id, { stage, note: null, day: null }));
  return id;
}
const draft = (jobId: number, createdAt: string, tailored = false) =>
  db.insert(drafts).values({ jobId, createdAt, cv: { summary: "a", lines: {}, skills: {} }, letter: { company: "Acme", role: "R", greeting: "Hi", paragraphs: [] }, answers: [], keywords: [], flags: [], model: "m", tailored: tailored ? { cv: testCv(), sources: {} } : null }).run();
const group = (id: string, of: number, replied: number, rejected = 0): ResultGroup => ({ id, label: id, sent: of, outcomes: { replied, rejected, silent: of - replied - rejected, waiting: 0 }, interviews: 0, old: { sent: of, replied, rejected } });

describe("results", () => {
  it("sort each application by its outcome: a reply counts even when a no followed", () => {
    sent(OLD, 85, "heard", "rejected");
    sent(OLD, 85, "interview");
    sent(OLD, 72, "rejected");
    sent(OLD, 70);
    sent(NEW, 65);
    sent(NEW, null);
    const r = results(db, NOW);
    expect(r).toMatchObject({ sent: 6, outcomes: { replied: 2, rejected: 1, silent: 1, waiting: 2 } });
    expect(r.byScore.map((g) => [g.label, g.sent, g.outcomes.replied, g.interviews])).toEqual([["80 or more", 2, 2, 1], ["70 to 79", 2, 0, 0], ["60 to 69", 1, 0, 0], ["No score", 1, 0, 0]]);
  });

  it("go by the draft you had when you sent it, not one made later", () => {
    const a = sent(OLD, 80);
    draft(a, "2026-11-01T10:00:00.000Z");
    draft(a, "2026-11-20T10:00:00.000Z", true);
    draft(sent(NEW, 80), "2026-11-27T10:00:00.000Z", true);
    sent(OLD, 80);
    expect(results(db, NOW).byCv.map((g) => [g.id, g.sent])).toEqual([["tailored", 1], ["lines", 1], ["none", 1]]);
  });

  it("leave new ones out of the rates, even answered ones", () => {
    sent(NEW, 80, "heard");
    sent(OLD, 80);
    expect(results(db, NOW).byScore[0]).toMatchObject({ outcomes: { replied: 1 }, old: { sent: 1, replied: 0 } });
  });

  it("are empty before you send anything", () => expect(results(db, NOW)).toMatchObject({ sent: 0, byCv: [], byScore: [] }));
});

describe("telling a difference from luck", () => {
  it("matches the textbook numbers", () => {
    expect(byLuck(3, 4, 1, 4)).toBeCloseTo(0.4857, 4); // Fisher's tea tasting
    expect(byLuck(1, 10, 11, 12 + 2)).toBeCloseTo(0.0028, 3);
    const [low, high] = likelyRange(1, 16);
    expect([low, high].map((x) => Math.round(x * 100))).toEqual([1, 28]);
    expect(likelyRange(0, 10)[0]).toBe(0);
  });

  it("calls only a gap that luck rarely gives", () => {
    expect(standsOut([group("80", 16, 1), group("70", 85, 1)], "replied")).toBeNull();
    expect(standsOut([group("tailored", 100, 12), group("lines", 100, 1)], "replied")).toMatchObject({ group: { id: "tailored" }, more: true, hits: 12, restHits: 1 });
    expect(standsOut([group("80", 16, 1, 3), group("70", 85, 1, 55)], "rejected")).toMatchObject({ more: false });
    expect(standsOut([group("only", 50, 5)], "replied")).toBeNull();
    expect(standsOut([], "replied")).toBeNull();
  });
});
