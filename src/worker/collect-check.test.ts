import { testCandidate } from "@/candidate/fakes";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { jobsAt, mergeDuplicates, saveFound, stageCounts } from "@/db/jobs";
import { queueRun, takeNextRun } from "@/db/runs";
import { jobs, notifications, runs } from "@/db/schema";
import { AUTO_TASKS, getSetting, setSetting } from "@/db/settings";
import { Pacer } from "@/lib/pacer";
import { fakeFetch, freehireJob, html, json, linkedInCard, linkedInPosting } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { checkHandler } from "./check";
import { collectHandler, type SourceDeps } from "./collect";
import { tick } from "./loop";

let db: AppDb;
const deps = (fetcher: typeof fetch): SourceDeps => ({ fetcher, linkedInPacer: new Pacer(0, 0), freehirePacer: new Pacer(0, 0), linkedInWaits: [0, 0, 0] });
const lastRun = (kind: string) => db.select().from(runs).where(eq(runs.kind, kind)).all().at(-1)!;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "jobPrefs", testCandidate);
  setSetting(db, "linkedInOn", true);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
  setSetting(db, "searches", {
    days: 14,
    freehire: [{ name: "backend", params: {} }],
    linkedin: { keywords: "junior", perCollect: 2 },
  });
  setSetting(db, "locationLists", [testList("nl", "de")]);
});

/** A location list of these countries, switched on, without remote jobs. */
function testList(...codes: string[]) {
  return { id: "test", name: "Test", active: true, remote: false, places: codes.map((code) => ({ kind: "country" as const, code })) };
}

describe("saving found jobs", () => {
  it("keeps one row for the same job found twice, and takes the text from the copy that has it", () => {
    const fromLinkedIn = { ...toFoundJob(freehireJob()), source: "linkedin" as const, sourceId: "9", url: "https://www.linkedin.com/jobs/view/9", description: null, details: {} };
    expect(saveFound(db, fromLinkedIn, null)).toBe(true);
    expect(saveFound(db, toFoundJob(freehireJob({ title: "Junior Backend Engineer (m/f/d)", company: "Acme GmbH" })), null)).toBe(false);

    const [row] = db.select().from(jobs).all();
    expect(row).toMatchObject({ source: "linkedin", description: "We build APIs with Python.\nYou know FastAPI.", alsoAt: [{ source: "freehire", url: "https://boards.example.com/acme/123" }] });
  });
});

describe("duplicates under reworded titles", () => {
  const found = (title: string, slug: string, company = "Medly AI") =>
    toFoundJob(freehireJob({ public_slug: slug, title, company, url: `https://example.com/${slug}` }));

  it("are recognised when found: one row, the other link kept", () => {
    expect(saveFound(db, found("Junior Fullstack Engineer", "a"), null)).toBe(true);
    expect(saveFound(db, found("Junior Fullstack Engineer — AI EdTech Impact", "b"), null)).toBe(false);
    expect(saveFound(db, found("Junior Python Developer", "c"), null)).toBe(true);
    expect(saveFound(db, found("Junior Fullstack Engineer", "d", "Other Co"), null)).toBe(true);
    const rows = db.select().from(jobs).all();
    expect(rows).toHaveLength(3);
    expect(rows[0].alsoAt).toEqual([{ source: "freehire", url: "https://example.com/b" }]);
  });

  it("already saved are dropped as duplicates of the first, and kept for you to see", () => {
    // Saved before the reworded-title check existed: insert both directly.
    for (const [title, slug] of [["Junior Java Developer", "a"], ["Junior Java Developer — Flexible Hours, Growth", "b"], ["Junior Python Developer", "c"]]) {
      db.insert(jobs).values({ ...found(title, slug, "GlobalProcure"), key: `globalprocure|${slug}|pt` }).run();
    }
    const pairs = mergeDuplicates(db);
    expect(pairs.map((p) => [p.kept.title, p.dropped.title])).toEqual([["Junior Java Developer", "Junior Java Developer — Flexible Hours, Growth"]]);
    const [first, second, third] = db.select().from(jobs).all();
    expect(first.alsoAt).toEqual([{ source: "freehire", url: "https://example.com/b" }]);
    expect(second).toMatchObject({ stage: "dropped", droppedBy: "duplicate", dropReason: `Same job as "Junior Java Developer" (#${first.id})` });
    expect(third.stage).toBe("new");
  });
});

describe("collect, then check", () => {
  it("saves new jobs, queues a check, and the check drops or passes each one with its reasons", async () => {
    // freehire's jobs are in Lisbon: Portugal is in the list too, after LinkedIn's two places of this collect.
    setSetting(db, "locationLists", [testList("nl", "de", "pt")]);
    const { fetcher, asked } = fakeFetch([
      [
        "freehire.me",
        json({
          data: [
            freehireJob(),
            freehireJob({ public_slug: "s", title: "Senior Backend Engineer" }),
            freehireJob({ public_slug: "g", title: "Backend Developer", company: "Beta", description: "Fluent German is required." }),
          ],
        }),
      ],
      ["location=Netherlands", html(linkedInCard("1", "Software Engineer", "Diligent", "Amsterdam, Netherlands") + linkedInCard("2", "Junior Backend Engineer", "Acme", "Lisbon, Portugal"))],
      ["location=Germany", html(linkedInCard("3", "Backend Developer", "Gamma", "Austin, Texas, United States"))],
      ["jobPosting/1", html(linkedInPosting("<p>We are unable to sponsor visas.</p>"))],
    ]);

    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    // 6 found; LinkedIn's Acme job is freehire's Acme job, so 5 are new.
    expect(lastRun("collect")).toMatchObject({ status: "done", summary: "5 new jobs (6 found). LinkedIn: 2 of 3 locations searched (Netherlands, Germany)" });
    expect(stageCounts(db)).toEqual({ new: 5 });

    await tick(db, { check: checkHandler(deps(fetcher)) });
    expect(lastRun("check")).toMatchObject({
      status: "done",
      summary: "5 checked: 1 passed, 4 dropped (Senior title 1, Requires German 1, Won't sponsor a visa 1, Outside your places 1)",
    });

    const byTitle = Object.fromEntries(db.select().from(jobs).all().map((j) => [`${j.company}: ${j.title}`, [j.stage, j.dropReason]]));
    expect(byTitle).toEqual({
      "Acme: Junior Backend Engineer": ["checked", null],
      "Acme: Senior Backend Engineer": ["dropped", "Senior title"],
      "Beta: Backend Developer": ["dropped", "Requires German"],
      "Diligent: Software Engineer": ["dropped", "Won't sponsor a visa"],
      "Gamma: Backend Developer": ["dropped", "Outside your places"],
    });
    // LinkedIn's Acme job was the same as freehire's, so no page was fetched for it; Gamma was dropped by place first.
    expect(asked.filter((u) => u.includes("jobPosting"))).toEqual([expect.stringContaining("jobPosting/1")]);
  });

  it("stops LinkedIn when a refusal lasts, and leaves the rest for the next collect and check", async () => {
    const { fetcher } = fakeFetch([
      ["freehire.me", json({ data: [] })],
      ["location=Netherlands", html(linkedInCard("1", "Software Engineer", "Diligent", "Amsterdam, Netherlands") + linkedInCard("2", "Backend Engineer", "Delta", "Utrecht, Netherlands"))],
      ["location=Germany", html("", 429)],
      ["jobPosting", html("", 999)],
    ]);

    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    expect(lastRun("collect").summary).toBe(
      "2 new jobs (2 found). LinkedIn: 1 of 2 locations searched (Netherlands). LinkedIn asked the app to stop (status 429, still after 3 retries), so the rest of LinkedIn waits for the next collect",
    );
    // Germany was refused, so the next collect starts with it.
    expect(getSetting(db, "linkedinNext")).toBe(1);

    await tick(db, { check: checkHandler(deps(fetcher)) });
    expect(lastRun("check").summary).toBe("0 checked: 0 passed, 0 dropped. 2 LinkedIn jobs wait for the next check (LinkedIn asked the app to stop (status 999))");
    expect(jobsAt(db, "new")).toHaveLength(2);
    // The collect and the check both met it: one notification says so.
    expect(db.select().from(notifications).all().filter((n) => n.kind === "problem")).toMatchObject([{ title: "LinkedIn asked the app to stop", body: "The rest of LinkedIn waits for the next collect." }]);
  });

  it("searches a few LinkedIn locations per collect, in turn", async () => {
    setSetting(db, "locationLists", [testList("nl", "de", "es")]);
    const { fetcher, asked } = fakeFetch([["freehire.me", json({ data: [] })], ["seeMoreJobPostings", html("")]]);
    const searchedIn = () => asked.filter((u) => u.includes("seeMoreJobPostings")).map((u) => new URL(u).searchParams.get("location"));

    for (let i = 0; i < 3; i++) {
      queueRun(db, "collect");
      await tick(db, { collect: collectHandler(deps(fetcher)) });
    }
    expect(searchedIn()).toEqual(["Netherlands", "Germany", "Spain", "Netherlands", "Germany", "Spain"]);
  });

  it("searches a focus country every collect, page after page, until two pages in a row bring nothing new", async () => {
    setSetting(db, "locationLists", [{ ...testList(), places: [{ kind: "country", code: "nl", focus: true }, { kind: "country", code: "de" }] }]);
    setSetting(db, "focusPages", 10);
    const nl = (id: string) => linkedInCard(id, `Junior Engineer ${id}`, `Company ${id}`, "Amsterdam, Netherlands");
    const { fetcher, asked } = fakeFetch([
      ["freehire.me", json({ data: [] })],
      ["location=Germany", html(linkedInCard("9", "Junior Developer", "Gamma", "Berlin, Germany"))],
      ["start=0", html(nl("1") + nl("2"))],
      ["start=10", html(nl("1") + nl("2"))],
      ["start=20", html(nl("3"))],
      ["start=30", html(nl("3"))],
      ["start=40", html(nl("1"))],
    ]);

    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    // Page 2 brought nothing new, page 3 did; pages 4 and 5 didn't, so page 6 wasn't asked for.
    const linkedIn = asked.filter((u) => u.includes("seeMoreJobPostings")).map((u) => `${new URL(u).searchParams.get("location")} ${new URL(u).searchParams.get("start")}`);
    expect(linkedIn).toEqual(["Netherlands 0", "Netherlands 10", "Netherlands 20", "Netherlands 30", "Netherlands 40", "Germany 0"]);
    expect(lastRun("collect").summary).toBe(
      "4 new jobs (8 found). New in your focus countries: Netherlands 3. LinkedIn focus: Netherlands 5 pages. LinkedIn: 1 of 1 other places searched (Germany)",
    );
    expect(db.select().from(notifications).all()).toMatchObject([{ kind: "jobs", title: "4 new jobs", body: "Netherlands 3", href: "/?found=last" }]);
    // freehire searched the focus country on its own, then the other places.
    expect(asked.filter((u) => u.includes("freehire.me")).map((u) => new URL(u).searchParams.getAll("countries"))).toEqual([["NL"], ["DE"]]);
  });

  it("never saves jobs from sites you skip, and drops the ones you have unless you drafted, sent or kept them", async () => {
    const at = (slug: string, url: string, title = `Junior Backend ${slug}`) => toFoundJob(freehireJob({ public_slug: slug, url, title, company: `Company ${slug}` }));
    for (const [slug, stage] of [["a", "scored"], ["b", "drafted"], ["c", "scored"], ["d", "scored"]] as const) {
      saveFound(db, at(slug, slug === "d" ? `https://boards.example.com/${slug}` : `https://uk.whatjobs.com/pub_api__cpl__${slug}`), null);
      db.update(jobs).set({ stage, keptByYou: slug === "c" }).where(eq(jobs.sourceId, slug)).run();
    }
    const { fetcher, asked } = fakeFetch([
      ["freehire.me", json({ data: [freehireJob({ public_slug: "e", url: "https://es.whatjobs.com/pub_api__cpl__e", title: "Junior Python Developer", company: "Echo" }), freehireJob()] })],
      ["seeMoreJobPostings", html("")],
    ]);
    setSetting(db, "locationLists", [testList("pt")]);

    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    expect(new URL(asked[0]).searchParams.getAll("source_exclude")).toEqual(["whatjobs"]);
    expect(lastRun("collect").summary).toBe("1 new job (1 found). LinkedIn: 1 of 1 locations searched (Portugal). Sites you skip: 1 job left out, 1 you had dropped");
    const bySlug = Object.fromEntries(db.select().from(jobs).all().map((j) => [j.sourceId, [j.stage, j.dropReason]]));
    expect(bySlug).toEqual({
      a: ["dropped", "From whatjobs, a site you skip"],
      b: ["drafted", null],
      c: ["scored", null],
      d: ["scored", null],
      "junior-backend-acme-x1": ["new", null],
    });
  });

  it("queues no check when nothing new was found", async () => {
    const { fetcher } = fakeFetch([["freehire.me", json({ data: [] })], ["seeMoreJobPostings", html("")]]);
    queueRun(db, "collect");
    await tick(db, { collect: collectHandler(deps(fetcher)) });
    expect(takeNextRun(db)).toBeNull();
  });
});
