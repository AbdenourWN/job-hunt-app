import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { jobsToDraft } from "@/db/drafts";
import { finishChecks, getJob, markSent, restoreJob, saveFit, saveFound } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { jobs, runs } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { jobFacts } from "@/fit/facts";
import { jobCard } from "@/fit/card";
import { toFit } from "@/fit/prompt";
import { Pacer } from "@/lib/pacer";
import { fakeFetch, freehireJob, html, json, linkedInPosting } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { freshnessHandler, lookBeforeDraft, type FreshnessDeps } from "./freshness";
import { tick } from "./loop";

let db: AppDb;
const deps = (fetcher: typeof fetch): FreshnessDeps => ({ fetcher, linkedInPacer: new Pacer(0, 0), freehirePacer: new Pacer(0, 0), freehireStatusPacer: new Pacer(0, 0), linkedInWaits: [0, 0, 0] });
const recent = () => new Date(Date.now() - 2 * 86_400_000).toISOString();

/** A job in the Inbox, scored. */
function add(over: Record<string, unknown>, score = 75, source: "freehire" | "linkedin" = "freehire"): number {
  const found = toFoundJob(freehireJob({ posted_at: recent(), ...over }));
  saveFound(db, source === "linkedin" ? { ...found, source, url: `https://www.linkedin.com/jobs/view/${found.sourceId}` } : found, null);
  const id = db.select({ id: jobs.id }).from(jobs).where(eq(jobs.sourceId, found.sourceId)).get()!.id;
  // Found four days ago, longer than any source's interval: a job found today counts as looked at.
  db.update(jobs).set({ firstSeenAt: new Date(Date.now() - 4 * 86_400_000).toISOString() }).where(eq(jobs.id, id)).run();
  finishChecks(db, id, []);
  saveFit(db, id, toFit({ n: 1, skills: score, level: score, direction: score, dealBreaker: null, reasons: [], gaps: [] }, "test"));
  return id;
}

async function run(fetcher: typeof fetch) {
  queueRun(db, "freshness", {});
  await tick(db, { freshness: freshnessHandler(deps(fetcher)) });
  return db.select().from(runs).all().at(-1)!;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "linkedInOn", true);
});

describe("the freshness run", () => {
  it("drops what freehire saw close and what LinkedIn closed, keeps the rest, and never drops a job you kept or sent", async () => {
    const open = add({ public_slug: "open-1", title: "Backend Developer", company: "Acme" });
    const closed = add({ public_slug: "closed-1", title: "Platform Engineer", company: "Globex" });
    const kept = add({ public_slug: "closed-2", title: "API Engineer", company: "Initech" });
    const sent = add({ public_slug: "closed-3", title: "Python Engineer", company: "Umbrella" });
    const onLinkedIn = add({ public_slug: "77", title: "Software Engineer", company: "Hooli" }, 75, "linkedin");
    // Scored low: LinkedIn isn't asked about it.
    const lowOnLinkedIn = add({ public_slug: "88", title: "Java Engineer", company: "Vandelay" }, 30, "linkedin");
    db.update(jobs).set({ keptByYou: true }).where(eq(jobs.id, kept)).run();
    markSent(db, sent, true);

    const now = new Date().toISOString();
    const { fetcher, asked } = fakeFetch([
      ["/jobs/open-1", json({ data: { closed_at: null, last_seen_at: now, reality: { class: "fresh", repost_count: 0 } } })],
      ["/jobs/closed-", json({ data: { closed_at: "2026-11-20T04:00:00Z", last_seen_at: "2026-11-19T00:00:00Z" } })],
      ["jobPosting/77", html(linkedInPosting("<p>Python</p>", { closed: true }))],
    ]);
    const done = await run(fetcher);

    expect(getJob(db, open)).toMatchObject({ stage: "scored", freshness: { odds: 100, proof: null, read: "freehire" } });
    expect(getJob(db, closed)).toMatchObject({ stage: "dropped", droppedBy: "check", dropReason: "Closed", freshness: { odds: 0, proof: "freehire saw it close on 2026-11-20" } });
    expect(getJob(db, closed)!.checks[0]).toEqual({ rule: "closed", effect: "drop", label: "Closed", evidence: "freehire saw it close on 2026-11-20" });
    expect(getJob(db, kept)).toMatchObject({ stage: "scored", freshness: { odds: 0 } });
    // A sent application has its own tracking: not looked at.
    expect(getJob(db, sent)!.freshness).toBeNull();
    expect(getJob(db, onLinkedIn)).toMatchObject({ stage: "dropped", dropReason: "Closed", freshness: { proof: "LinkedIn: No longer accepting applications" } });
    expect(getJob(db, lowOnLinkedIn)).toMatchObject({ stage: "scored", freshness: { read: "posting" } });
    expect(asked.filter((u) => u.includes("jobPosting"))).toEqual([expect.stringContaining("jobPosting/77")]);
    expect(done).toMatchObject({ status: "done", summary: "5 jobs looked at: 2 closed, 0 probably expired, dropped" });

    // Restored: back in, kept for good.
    restoreJob(db, closed);
    expect(getJob(db, closed)).toMatchObject({ stage: "scored", keptByYou: true });
  });

  it("looks again only when the last look is old, and leaves LinkedIn's jobs for later when LinkedIn wants it to stop", async () => {
    add({ public_slug: "open-1", title: "Backend Developer", company: "Acme" });
    add({ public_slug: "77", title: "Software Engineer", company: "Hooli" }, 75, "linkedin");
    const { fetcher, asked } = fakeFetch([
      ["/jobs/open-1", json({ data: { closed_at: null, last_seen_at: new Date().toISOString() } })],
      ["jobPosting", html("", 999)],
    ]);
    expect(await run(fetcher)).toMatchObject({ status: "done", summary: expect.stringContaining("1 left for the next look (LinkedIn asked the app to stop (status 999))") });
    asked.length = 0;
    expect(await run(fetcher)).toMatchObject({ summary: expect.stringContaining("1 left for the next look") });
    // freehire's job was looked at an instant ago: not again.
    expect(asked.some((u) => u.includes("/jobs/open-1"))).toBe(false);
  });

  it("leaves a job the last collect just found for tomorrow's look", async () => {
    const id = add({ public_slug: "open-1", title: "Backend Developer", company: "Acme" });
    db.update(jobs).set({ firstSeenAt: new Date().toISOString() }).where(eq(jobs.id, id)).run();
    const { fetcher, asked } = fakeFetch([]);
    expect(await run(fetcher)).toMatchObject({ summary: "No jobs due a look" });
    expect(asked).toEqual([]);
  });
});

describe("the posting's link", () => {
  it("is freehire's redirect when freehire gives no link of its own, and never empty", () => {
    expect(toFoundJob(freehireJob({ url: "", apply_url: "https://freehire.me/api/v1/go/junior-backend-acme-x1?src=web" })).url).toBe("https://freehire.me/api/v1/go/junior-backend-acme-x1?src=api");
    expect(toFoundJob(freehireJob({ url: "", apply_url: null })).url).toBe("https://freehire.me/jobs/junior-backend-acme-x1");
    expect(toFoundJob(freehireJob()).url).toBe("https://boards.example.com/acme/123");
  });

  it("is mended by the freshness run when freehire's changed, and a posting's own link is kept", async () => {
    const empty = add({ public_slug: "a", title: "Backend Developer", company: "Acme" });
    const own = add({ public_slug: "b", title: "Platform Engineer", company: "Globex" });
    db.update(jobs).set({ url: "" }).where(eq(jobs.id, empty)).run();
    const live = { closed_at: null, last_seen_at: new Date().toISOString(), url: "", apply_url: "https://freehire.me/api/v1/go/x?src=web" };
    const { fetcher } = fakeFetch([["/jobs/a", json({ data: { ...live, apply_url: "https://freehire.me/api/v1/go/a?src=web" } })], ["/jobs/b", json({ data: live })]]);
    await run(fetcher);
    expect(getJob(db, empty)?.url).toBe("https://freehire.me/api/v1/go/a?src=api");
    expect(getJob(db, own)?.url).toBe("https://boards.example.com/acme/123");
  });
});

describe("drafts and the freshness check", () => {
  it("leaves a probably closed job out of the drafts, and puts the likelier one first at the same score", () => {
    const a = add({ public_slug: "a", title: "Backend Developer", company: "Acme" }, 80);
    const b = add({ public_slug: "b", title: "Platform Engineer", company: "Globex" }, 80);
    const c = add({ public_slug: "c", title: "API Engineer", company: "Initech" }, 80);
    const at = new Date().toISOString();
    db.update(jobs).set({ freshness: { odds: 60, proof: null, signals: [], read: "posting", at } }).where(eq(jobs.id, a)).run();
    db.update(jobs).set({ freshness: { odds: 30, proof: null, signals: [], read: "posting", at } }).where(eq(jobs.id, c)).run();
    expect(jobsToDraft(db, 70).map((j) => j.id)).toEqual([b, a]);
  });

  it("looks at freehire just before an automatic draft, for free", async () => {
    const id = add({ public_slug: "closed-1", title: "Backend Developer", company: "Acme" });
    const { fetcher } = fakeFetch([["/jobs/closed-1", json({ data: { closed_at: "2026-11-20T04:00:00Z" } })]]);
    expect(await lookBeforeDraft(db, getJob(db, id)!, fetcher)).toMatchObject({ odds: 0 });
    expect(getJob(db, id)?.stage).toBe("dropped");
  });
});

describe("the facts the fit check gets", () => {
  it("quotes the experience asked and states a deadline, on the job's card", () => {
    const id = add({ public_slug: "f", description: "Requirements\n3+ years of experience with Go\nApplication deadline: 30 December 2026" });
    const facts = jobFacts(db, getJob(db, id)!, new Date("2026-11-25T00:00:00Z"));
    expect(facts).toEqual(['Experience asked: "3+ years of experience with Go"', "Deadline: 2026-12-30"]);
    expect(jobCard(getJob(db, id)!, 1, facts)).toContain('Facts: Experience asked: "3+ years of experience with Go" · Deadline: 2026-12-30');
  });

  it("caps the score at 30 above its weakest part", () => {
    expect(toFit({ n: 1, skills: 20, level: 90, direction: 90, dealBreaker: null, reasons: [], gaps: [] }, "test").score).toBe(50);
    expect(toFit({ n: 1, skills: 80, level: 70, direction: 90, dealBreaker: null, reasons: [], gaps: [] }, "test").score).toBe(81);
  });
});
