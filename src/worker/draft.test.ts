import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { draftsToday, jobsToDraft, saveAnswers } from "@/db/drafts";
import { finishChecks, saveFit, saveFound } from "@/db/jobs";
import { queueRun, takeNextRun } from "@/db/runs";
import { drafts, jobs, notifications, runs } from "@/db/schema";
import { AUTO_TASKS, getSetting, setSetting } from "@/db/settings";
import { testCv } from "@/draft/fakes";
import { LatexError, type Compile } from "@/draft/latex";
import type { DraftAnswer, TailoredAnswer } from "@/draft/prompt";
import { toFit } from "@/fit/prompt";
import { europeLists, freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { draftHandler } from "./draft";
import { fitHandler } from "./fit";
import { tick } from "./loop";

let db: AppDb;
let dir: string;
let draftsDir: string;

const PARAGRAPH = "I built a FastAPI service that answers 40 requests per second for a small team of users at Acme. ".repeat(5);

const answer = (over: Partial<DraftAnswer> = {}): DraftAnswer => ({
  keywords: ["Python", "FastAPI", "Kubernetes"],
  cv: { title: "Junior Backend Engineer", summary: "backend", lines: [{ id: "acme", chosen: [1, 2, 5] }], skills: [{ group: "Languages", items: ["Python", "Go", "C#", "TypeScript"] }] },
  letter: { company: "Acme", role: "Junior Backend Engineer", greeting: "Dear Hiring Team at Acme,", paragraphs: [PARAGRAPH, PARAGRAPH, PARAGRAPH] },
  answers: [{ question: "Why Acme?", answer: "Acme builds APIs in Python, which is my daily work." }],
  ...over,
});

/** A fake Claude that answers every draft request the same way. */
const fakeClaude = (reply: DraftAnswer | TailoredAnswer = answer()) =>
  vi.fn<ClaudeRunner>(async () => ({
    json: { type: "result", subtype: "success", is_error: false, structured_output: reply, total_cost_usd: 0.06, usage: { input_tokens: 3000, output_tokens: 1200 } },
    output: "",
    code: 0,
    durationMs: 30_000,
  }));

/** A fake pdflatex: one page, unless the CV shows more than `cvLines` lines. */
const fakeCompile = (cvLines = 99) =>
  vi.fn<Compile>(async (source) => {
    const items = (source.match(/\\item /g) ?? []).length;
    const isCv = source.includes("\\section{");
    return { bytes: Buffer.from("%PDF-fake"), pages: isCv && items > cvLines ? 2 : 1, text: "Test Person test.person@example.com Python FastAPI" };
  });

/** Scored jobs with these scores, in this order. */
function addScoredJobs(...scores: number[]) {
  scores.forEach((s, i) => {
    saveFound(db, toFoundJob(freehireJob({ public_slug: `j${i}`, title: `Junior Backend Engineer ${i + 1}`, url: `https://example.com/${i}` })), null);
  });
  db.select()
    .from(jobs)
    .all()
    .forEach((j, i) => {
      finishChecks(db, j.id, []);
      saveFit(db, j.id, toFit({ n: 1, skills: scores[i], level: scores[i], direction: scores[i], dealBreaker: null, reasons: ["Python matches"], gaps: [] }, "claude-sonnet-4-6"));
    });
}

async function draftRun(deps: Parameters<typeof draftHandler>[0], params: Record<string, unknown> = {}) {
  queueRun(db, "draft", params);
  await tick(db, { draft: draftHandler({ draftsDir, look: async () => null, ...deps }) });
  return db.select().from(runs).all().at(-1)!;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "locationLists", europeLists);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  draftsDir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-drafts-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer. Built a FastAPI service at Acme.", "utf8");
  writeFileSync(path.join(dir, "cv.json"), JSON.stringify(testCv()), "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
  rmSync(draftsDir, { recursive: true, force: true });
});

describe("a tailored draft", () => {
  const tailored: TailoredAnswer = {
    ...answer(),
    cv: {
      title: "Junior Backend Engineer",
      summary: "Backend engineer who built a FastAPI service and data pipelines in Python.",
      entries: [{ id: "acme", lines: [{ text: "Built a FastAPI service for 40 requests per second.", from: [1] }, { text: "Led a React dashboard project.", from: [3] }] }],
      skills: [{ group: "Languages", items: ["Python", "Go"] }, { group: "Back-End", items: ["FastAPI"] }],
    },
  };

  it("writes the CV from your detailed resume, when the setting or this run says so", async () => {
    const detailed = { ...testCv(), name: "Old Name" };
    detailed.projects = [];
    writeFileSync(path.join(dir, "cv-detailed.json"), JSON.stringify(detailed), "utf8");
    addScoredJobs(90);
    setSetting(db, "cvMode", "tailored");
    const claude = fakeClaude(tailored);
    expect(await draftRun({ runner: claude, compile: fakeCompile() })).toMatchObject({ status: "done" });
    const system = claude.mock.calls[0][0][claude.mock.calls[0][0].indexOf("--system-prompt") + 1];
    expect(system).toContain("Their detailed resume:");
    expect(system).not.toContain("Choose 3 of these");

    const [draft] = db.select().from(drafts).all();
    expect(draft.tailored!.cv).toMatchObject({ name: "Test Person", experience: [{ lines: ["Built a FastAPI service for 40 requests per second.", "Built a React dashboard for the support team."] }], projects: [] });
    expect(draft.cv).toMatchObject({ title: "Junior Backend Engineer", summary: "tailored", lines: { acme: [1, 2] } });
    expect(draft.flags.map((f) => f.label)).toContain("Your own words are used in 1 place where a rewrite said more than your resume");
    const tex = readFileSync(path.join(draftsDir, draft.folder!, "cv.tex"), "utf8");
    expect(tex).toContain("Built a FastAPI service for 40 requests per second.");
    expect(tex).not.toContain("12 data pipelines");

    // The same job the other way, whatever the setting says.
    await draftRun({ runner: fakeClaude(), compile: fakeCompile() }, { jobIds: [1], mode: "lines" });
    expect(db.select().from(drafts).all().at(-1)).toMatchObject({ tailored: null, cv: { summary: "backend" } });
  });

  it("stops before asking Claude when there is no detailed resume", async () => {
    addScoredJobs(90);
    const claude = fakeClaude(tailored);
    expect(await draftRun({ runner: claude, compile: fakeCompile() }, { jobIds: [1], mode: "tailored" })).toMatchObject({ status: "failed" });
    expect(claude).not.toHaveBeenCalled();
  });
});

describe("the draft run", () => {
  it("drafts the best scored jobs, best first, and saves the PDFs, the LaTeX and what the checks found", async () => {
    addScoredJobs(75, 90, 60);
    saveAnswers(db, [{ question: "When can you start?", answer: "Immediately." }]);
    const claude = fakeClaude();
    const run = await draftRun({ runner: claude, compile: fakeCompile() });

    expect(run).toMatchObject({ status: "done", summary: "2 drafted (2 flags to look at)" });
    // One for each job, as soon as its draft is saved, opening that job.
    const [second, first] = db.select().from(jobs).all().filter((j) => j.stage === "drafted").sort((a, b) => b.fit!.score - a.fit!.score);
    expect(db.select().from(notifications).all()).toMatchObject([
      { kind: "drafts", title: `Draft ready: ${second.title}`, href: `/jobs/${second.id}` },
      { kind: "drafts", title: `Draft ready: ${first.title}`, href: `/jobs/${first.id}` },
    ]);
    const [args, prompt] = claude.mock.calls[0];
    expect(args[args.indexOf("--model") + 1]).toBe("claude-sonnet-4-6");
    expect(args[args.indexOf("--effort") + 1]).toBe("low");
    const system = args[args.indexOf("--system-prompt") + 1];
    expect(system).toContain("Choose 3 of these 5 lines:");
    expect(system).toContain("Questions their saved answers already cover:\n- When can you start?");
    expect(prompt).toMatch(/^Draft the application for this job\.\n\nJob: Junior Backend Engineer 2 at Acme\n/);
    expect(prompt).toContain("Fit check: score 90. Why: Python matches. Gaps: none.");
    expect(prompt).toContain("We build APIs with Python.");

    const byTitle = Object.fromEntries(db.select().from(jobs).all().map((j) => [j.title, j.stage]));
    expect(byTitle).toEqual({ "Junior Backend Engineer 1": "drafted", "Junior Backend Engineer 2": "drafted", "Junior Backend Engineer 3": "scored" });

    const [best] = db.select().from(drafts).all();
    expect(best).toMatchObject({
      jobId: 2,
      folder: "2-acme-junior-backend-engineer-2",
      cv: { title: "Junior Backend Engineer", summary: "backend", lines: { acme: [1, 2, 5], site: [1] }, skills: { Languages: ["Python", "Go", "C#", "TypeScript"] } },
      answers: [{ question: "Why Acme?", answer: "Acme builds APIs in Python, which is my daily work." }],
      model: "claude-sonnet-4-6",
    });
    // 40 is in the CV; the letter's word count is fine; the fake PDF lacks Kubernetes.
    expect(best.flags).toEqual([{ check: "ats", label: "The CV doesn't mention 1 of the 3 terms the posting asks for", evidence: "Kubernetes" }]);
    expect(readdirSync(path.join(draftsDir, best.folder!)).sort()).toEqual(["Test Person - CV.pdf", "Test Person - Cover Letter.pdf", "cv.tex", "letter.tex"]);
    expect(readFileSync(path.join(draftsDir, best.folder!, "cv.tex"), "utf8")).toContain("Cut deploy time with a CI pipeline");
    for (const file of ["cv.tex", "letter.tex"]) expect(readFileSync(path.join(draftsDir, best.folder!, file), "utf8")).toContain("{\\large Junior Backend Engineer \\,\\textbar\\, Backend \\& Web}");
  });

  it("stops at the day's allowance, and drafts the jobs you name whatever their score, outside the allowance", async () => {
    addScoredJobs(75, 90, 60);
    setSetting(db, "draftsPerDay", 1);
    expect((await draftRun({ runner: fakeClaude(), compile: fakeCompile() })).summary).toBe("1 drafted (1 flag to look at). 1 more job scored 70 or more is waiting");
    expect((await draftRun({ runner: fakeClaude(), compile: fakeCompile() })).summary).toBe("Today's 1 drafts are made; 1 jobs wait for tomorrow");

    const claude = fakeClaude();
    expect((await draftRun({ runner: claude, compile: fakeCompile() }, { jobIds: [3] })).summary).toBe("1 drafted (1 flag to look at)");
    expect(db.select().from(jobs).where(eq(jobs.id, 3)).get()!.stage).toBe("drafted");
    // The draft you asked for doesn't use up the allowance.
    expect(draftsToday(db)).toBe(1);
  });

  it("drafts your focus countries first, best score first inside each group, and leaves out what's below the score", async () => {
    addScoredJobs(95, 72, 75, 60, 80);
    const countries = [["fr"], ["nl"], ["at", "de"], ["es"], []];
    db.select().from(jobs).all().forEach((j, i) => db.update(jobs).set({ countries: countries[i] }).where(eq(jobs.id, j.id)).run());
    const titles = () => jobsToDraft(db, 70).map((j) => j.title.at(-1));

    // Germany among other places counts; Spain's 60 stays out; a job with no country goes with the others.
    expect(titles()).toEqual(["3", "2", "1", "5"]);

    setSetting(db, "draftsPerDay", 2);
    await draftRun({ runner: fakeClaude(), compile: fakeCompile() });
    expect(db.select().from(drafts).all().map((d) => d.jobId)).toEqual([3, 2]);
  });

  it("goes by the score alone when no list has a focus country", () => {
    addScoredJobs(95, 72);
    db.update(jobs).set({ countries: ["nl"] }).where(eq(jobs.id, 2)).run();
    expect(jobsToDraft(db, 70).map((j) => j.id)).toEqual([2, 1]);

    const lists = getSetting(db, "locationLists").map((l) => ({ ...l, active: false }));
    setSetting(db, "locationLists", lists);
    expect(jobsToDraft(db, 70).map((j) => j.id)).toEqual([1, 2]);
  });

  it("falls back on a wrong choice, flags the writing and the numbers, and cuts a line when the CV runs over a page", async () => {
    addScoredJobs(80);
    const reply = answer({
      cv: { title: "Head of Platform", summary: "backend", lines: [{ id: "acme", chosen: [1, 4, 5] }], skills: [] },
      letter: { company: "Acme", role: "Engineer", greeting: "Dear Team,", paragraphs: ["Furthermore, I leveraged Python to cut costs by 70%; it worked."] },
    });
    await draftRun({ runner: fakeClaude(reply), compile: fakeCompile(3) });

    const [draft] = db.select().from(drafts).all();
    expect(draft.cv.lines).toEqual({ acme: [1, 2], site: [1] });
    expect(draft.flags.map((f) => `${f.check}: ${f.label}`)).toEqual([
      "choice: Claude chose two acme lines that state the same figure (40), so your first 3 are used",
      "choice: Your own headline is used: the title proposed for this job isn't the posting's",
      `writing: Banned word: "leveraged"`,
      `writing: A sentence starts with "Furthermore"`,
      "writing: A semicolon",
      `facts: "70" is not in your profile, your CV or the posting`,
      "length: The letter has 11 words (the aim is 250 to 330)",
      "pages: The CV ran over one page, so 1 line was left out",
      "ats: The CV doesn't mention 1 of the 3 terms the posting asks for",
    ]);
    expect(draft.flags.find((f) => f.check === "pages")!.evidence).toBe("acme line 3");
  });

  it("keeps the draft without PDFs when LaTeX fails, and never writes over an earlier draft's folder", async () => {
    addScoredJobs(80);
    const failing = vi.fn<Compile>(async () => {
      throw new LatexError("pdflatex could not build the PDF: ! Undefined control sequence.");
    });
    expect((await draftRun({ runner: fakeClaude(), compile: failing })).summary).toBe("1 drafted (1 flag to look at). 1 without PDFs: LaTeX failed, see the draft's flags");
    const [first] = db.select().from(drafts).all();
    expect(first).toMatchObject({ folder: null });
    expect(first.flags[0]).toEqual({ check: "pdf", label: "The PDFs could not be built", evidence: "pdflatex could not build the PDF: ! Undefined control sequence." });

    await draftRun({ runner: fakeClaude(), compile: fakeCompile() }, { jobIds: [1] });
    await draftRun({ runner: fakeClaude(), compile: fakeCompile() }, { jobIds: [1] });
    expect(db.select().from(drafts).all().map((d) => d.folder)).toEqual([null, "1-acme-junior-backend-engineer-1", "1-acme-junior-backend-engineer-1-2"]);
    expect(existsSync(path.join(draftsDir, "1-acme-junior-backend-engineer-1", "cv.tex"))).toBe(true);
  });

  it("is queued by a fit run that scored a job high enough", async () => {
    saveFound(db, toFoundJob(freehireJob()), null);
    for (const j of db.select().from(jobs).all()) finishChecks(db, j.id, []);
    const claude = vi.fn<ClaudeRunner>(async () => ({
      json: { type: "result", subtype: "success", structured_output: { jobs: [{ n: 1, skills: 90, level: 80, direction: 85, dealBreaker: null, reasons: [], gaps: [] }] }, total_cost_usd: 0.01 },
      output: "",
      code: 0,
      durationMs: 1000,
    }));
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(claude) });
    expect(db.select().from(runs).get()!.summary).toBe("1 scored, 0 dropped for a deal-breaker. Drafts queued for the best ones");
    expect(takeNextRun(db)?.kind).toBe("draft");
  });

  it("isn't queued by a fit run while the automatic drafts are off", async () => {
    setSetting(db, "autoTasks", { draft: false });
    saveFound(db, toFoundJob(freehireJob()), null);
    for (const j of db.select().from(jobs).all()) finishChecks(db, j.id, []);
    const claude = vi.fn<ClaudeRunner>(async () => ({
      json: { type: "result", subtype: "success", structured_output: { jobs: [{ n: 1, skills: 90, level: 80, direction: 85, dealBreaker: null, reasons: [], gaps: [] }] }, total_cost_usd: 0.01 },
      output: "",
      code: 0,
      durationMs: 1000,
    }));
    queueRun(db, "fit");
    await tick(db, { fit: fitHandler(claude) });
    expect(db.select().from(runs).get()!.summary).toBe("1 scored, 0 dropped for a deal-breaker");
    expect(takeNextRun(db)).toBeNull();
  });
});
