import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { fixCostLabel } from "@/db/activity";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { canFix, draftsToday, getDraft, saveDraft, setFixDeclined, setFlagCleared, type Draft } from "@/db/drafts";
import { getJob, saveFound } from "@/db/jobs";
import { activeFix, queueRun, takeNextRun } from "@/db/runs";
import { claudeCalls, drafts, jobs, notifications, runs, type DraftFix, type DraftFlag } from "@/db/schema";
import { testCv } from "@/draft/fakes";
import type { FixAnswer } from "@/draft/fix";
import type { Compile } from "@/draft/latex";
import { freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { fixHandler, reviseHandler } from "./fix";
import { tick } from "./loop";

let db: AppDb;
let dir: string;
let draftsDir: string;

const DASH = "I built a FastAPI service — it answers 40 requests per second.";
const FILLER = "The service runs on FastAPI at Acme and I wrote it in Python for a small team there. ";
const PARAGRAPH = `${DASH} ${FILLER.repeat(15)}`;
const FLAGS: DraftFlag[] = [
  { check: "writing", label: "A dash between clauses", evidence: DASH },
  { check: "choice", label: "Claude chose two acme lines that state the same figure (40), so your first 3 are used", evidence: "1, 4, 5" },
  { check: "ats", label: "The CV doesn't mention 2 of the 4 terms the posting asks for", evidence: "HTTP APIs, Kubernetes" },
];
const AFTER = "I built a FastAPI service that answers 40 requests per second.";
const PROOF = "handling 40 requests per second";

const reply: FixAnswer = {
  rewrites: [{ flags: [1], before: DASH, after: AFTER, proof: PROOF }],
  lines: [{ flag: 2, id: "acme", chosen: [1, 3, 5] }],
  terms: [
    { term: "HTTP APIs", have: true, proof: "REST APIs", group: "Back-End", why: "" },
    { term: "Kubernetes", have: false, proof: "", group: "", why: "A real gap" },
  ],
  leave: [],
};

const fakeClaude = (answer: FixAnswer = reply) =>
  vi.fn<ClaudeRunner>(async () => ({
    json: { type: "result", subtype: "success", is_error: false, structured_output: answer, total_cost_usd: 0.04, usage: { input_tokens: 3000, output_tokens: 500 } },
    output: "",
    code: 0,
    durationMs: 20_000,
  }));

/** A fake pdflatex: one page, and the PDF reads back as the source, so a term added to the CV really shows up. */
const compile = vi.fn<Compile>(async (source) => ({ bytes: Buffer.from("%PDF-fake"), pages: 1, text: source }));

function addDraft(over: Partial<typeof drafts.$inferInsert> = {}): Draft {
  saveFound(db, toFoundJob(freehireJob()), null);
  const job = db.select().from(jobs).all()[0];
  const id = saveDraft(db, {
    jobId: job.id,
    cv: { summary: "backend", lines: { acme: [1, 2, 3], site: [1] }, skills: { Languages: ["Python", "TypeScript", "C#", "Go"], "Back-End": ["FastAPI", "Node.js", "REST APIs"] } },
    letter: { company: "Acme", role: "Junior Backend Engineer", greeting: "Dear Hiring Team at Acme,", paragraphs: [PARAGRAPH] },
    answers: [{ question: "Why Acme?", answer: "Acme builds APIs in Python." }],
    keywords: ["Python", "FastAPI", "HTTP APIs", "Kubernetes"],
    folder: "1-acme-first",
    flags: FLAGS,
    model: "claude-sonnet-4-6",
    ...over,
  });
  return getDraft(db, id)!;
}

async function suggest(draft: Draft, claude = fakeClaude()) {
  queueRun(db, "fix", { draftId: draft.id });
  await tick(db, { fix: fixHandler({ runner: claude }) });
  return { run: db.select().from(runs).all().at(-1)!, claude, draft: getDraft(db, draft.id)! };
}

/** Applies the suggestions at these places in the list. */
async function revise(draft: Draft, picks: number[]) {
  queueRun(db, "revise", { draftId: draft.id, picks });
  await tick(db, { revise: reviseHandler({ compile, draftsDir }) });
  return db.select().from(runs).all().at(-1)!;
}

const indexOf = (draft: Draft, kind: DraftFix["kind"]) => draft.fixes!.items.findIndex((f) => f.kind === kind);

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  draftsDir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-drafts-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer. Built a FastAPI service at Acme.", "utf8");
  writeFileSync(path.join(dir, "cv.json"), JSON.stringify(testCv()), "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
  compile.mockClear();
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
  rmSync(draftsDir, { recursive: true, force: true });
});

describe("a tailored draft's fixes", () => {
  it("shows Claude the CV written for the job, takes facts from the detailed resume, and keeps the CV on the new draft", async () => {
    const detailed = testCv();
    detailed.experience[0].lines.push("Tested HTTP APIs with 9 colleagues.");
    detailed.skills[1].items.push("HTTP APIs");
    writeFileSync(path.join(dir, "cv-detailed.json"), JSON.stringify(detailed), "utf8");
    const own = testCv();
    own.summaries = { tailored: "Backend engineer for this job." };
    own.experience[0] = { ...own.experience[0], show: 1, lines: ["Built one FastAPI service."] };
    own.projects = [];
    const tailored = { cv: own, sources: { acme: [{ from: ["Built a **FastAPI** service handling 40 requests per second."] }] } };
    const cv = { summary: "tailored", lines: { acme: [1] }, skills: { Languages: ["Python", "TypeScript", "C#", "Go"], "Back-End": ["FastAPI", "Node.js", "REST APIs"] } };
    const { claude, draft } = await suggest(addDraft({ tailored, cv }), fakeClaude({ ...reply, lines: [], rewrites: [{ flags: [1], before: DASH, after: AFTER, proof: "with 9 colleagues" }] }));
    const [args, prompt] = claude.mock.calls[0];
    expect(prompt).toContain("acme: Built one FastAPI service.");
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("Tested HTTP APIs with 9 colleagues.");
    expect(draft.fixes!.items[0]).toMatchObject({ kind: "words", proof: { from: "your CV" } });

    expect(await revise(draft, [indexOf(draft, "words")])).toMatchObject({ status: "done" });
    expect(db.select().from(drafts).all().at(-1)).toMatchObject({ fixedFrom: draft.id, tailored });
    expect(compile.mock.calls.some(([source]) => source.includes("Built one FastAPI service."))).toBe(true);
  });
});

describe("Suggest fixes", () => {
  it("asks Claude once, checks the answer and saves it, changing nothing else about the draft", async () => {
    const before = addDraft();
    const { run, claude, draft } = await suggest(before);

    expect(run).toMatchObject({ status: "done", summary: "3 fixes suggested" });
    expect(claude).toHaveBeenCalledTimes(1);
    const [args, prompt] = claude.mock.calls[0];
    expect(args[args.indexOf("--model") + 1]).toBe("claude-sonnet-4-6");
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("You change nothing yourself");
    expect(prompt).toContain("1. [writing] A dash between clauses");
    expect(prompt).toContain("Terms the CV doesn't mention: HTTP APIs, Kubernetes");
    expect(db.select().from(claudeCalls).all()).toMatchObject([{ purpose: "fix", ok: true }]);

    expect(draft.fixes!.items.map((f) => f.kind)).toEqual(["words", "lines", "term", "gap"]);
    expect({ ...draft, fixes: null }).toEqual(before);
    expect(db.select().from(drafts).all()).toHaveLength(1);
    expect(db.select().from(notifications).all()).toMatchObject([{ kind: "drafts", title: `Fixes ready: ${getJob(db, draft.jobId)!.title}`, href: `/review/${draft.id}#fixes` }]);
  });

  it("counts what the code threw out, and keeps why", async () => {
    const { run, draft } = await suggest(addDraft(), fakeClaude({ ...reply, rewrites: [{ flags: [1], before: DASH, after: "I leveraged FastAPI.", proof: PROOF }] }));
    expect(run.summary).toBe("2 fixes suggested, 1 thrown out by the checks");
    expect(draft.fixes!.thrown).toEqual([{ what: "I leveraged FastAPI.", why: `It adds a problem: Banned word: "leveraged"` }]);
  });

  it("tells Claude what was thrown out when you ask again", async () => {
    const { draft } = await suggest(addDraft(), fakeClaude({ ...reply, rewrites: [{ flags: [1], before: DASH, after: "I leveraged FastAPI.", proof: PROOF }] }));
    const { claude, draft: again } = await suggest(draft);
    expect(claude.mock.calls[0][1]).toContain(`Thrown out:\n- "I leveraged FastAPI.": It adds a problem`);
    expect(again.fixes!.thrown).toEqual([]);
  });

  it("shows the words that back a rewrite", async () => {
    const { draft } = await suggest(addDraft());
    expect(draft.fixes!.items[indexOf(draft, "words")]).toMatchObject({ proof: { quote: PROOF, from: "your CV" } });
  });

  it("asks nothing when no flag can be fixed", async () => {
    const { run, claude } = await suggest(addDraft({ flags: [{ check: "pages", label: "The CV is 2 pages", evidence: null }] }));
    expect(run).toMatchObject({ status: "done", summary: "Nothing here that a change can fix" });
    expect(claude).not.toHaveBeenCalled();
  });

  it("prices its button from its own requests once there are some", async () => {
    const draft = addDraft();
    expect(fixCostLabel(db)).toBe("about $0.05");
    await suggest(draft);
    expect(fixCostLabel(db)).toBe("about $0.04");
  });
});

describe("Applying fixes", () => {
  it("makes a new draft with new files and asks Claude nothing; the old draft and its files stay", async () => {
    const { draft } = await suggest(addDraft());
    const calls = db.select().from(claudeCalls).all().length;
    const job = getJob(db, draft.jobId)!;

    const run = await revise(draft, [indexOf(draft, "words"), indexOf(draft, "lines"), indexOf(draft, "term")]);

    const [old, fixed] = db.select().from(drafts).all();
    expect(run).toMatchObject({ status: "done", summary: `Draft #${fixed.id} made from #${old.id}: 3 flags before, 1 now` });
    expect(db.select().from(claudeCalls).all()).toHaveLength(calls);
    expect(old).toEqual(draft);

    expect(fixed).toMatchObject({ jobId: job.id, fixedFrom: old.id, model: old.model, keywords: old.keywords });
    expect(fixed.letter.paragraphs[0]).toContain(AFTER);
    expect(fixed.letter.paragraphs[0]).not.toContain("—");
    expect(fixed.cv.lines.acme).toEqual([1, 3, 5]);
    expect(fixed.cv.skills["Back-End"]).toEqual(["HTTP APIs", "FastAPI", "Node.js", "REST APIs"]);

    // The checks ran again on the new draft: the dash, the fallback and the added term are gone, Kubernetes stays.
    expect(fixed.flags).toEqual([{ check: "ats", label: "The CV doesn't mention 1 of the 4 terms the posting asks for", evidence: "Kubernetes" }]);
    expect(readdirSync(path.join(draftsDir, fixed.folder!)).sort()).toEqual(["Test Person - CV.pdf", "Test Person - Cover Letter.pdf", "cv.tex", "letter.tex"]);
    const tex = readFileSync(path.join(draftsDir, fixed.folder!, "cv.tex"), "utf8");
    expect(tex).toContain("HTTP APIs, FastAPI");
    expect(tex).toContain("Cut deploy time with a CI pipeline");

    expect(db.select().from(notifications).all().at(-1)).toMatchObject({ kind: "drafts", title: `Draft fixed: ${job.title}`, body: `${job.company} · 3 flags before, 1 now`, href: `/review/${fixed.id}` });
  });

  it("applies only what you ticked, and carries the rest over for free", async () => {
    const { draft } = await suggest(addDraft());
    await revise(draft, [indexOf(draft, "words")]);

    const fixed = db.select().from(drafts).all()[1];
    expect(fixed.cv.skills["Back-End"]).toEqual(["FastAPI", "Node.js", "REST APIs"]);
    expect(fixed.cv.lines.acme).toEqual([1, 2, 3]);
    // Its fallback is still true, and the rebuild can't see it by itself.
    expect(fixed.flags.map((f) => f.check)).toEqual(["choice", "ats"]);
    expect(fixed.fixes!.items.map((f) => f.kind)).toEqual(["lines", "term", "gap"]);

    await revise(fixed, [indexOf(fixed, "term")]);
    const last = db.select().from(drafts).all()[2];
    expect(last).toMatchObject({ fixedFrom: fixed.id });
    expect(last.cv.skills["Back-End"][0]).toBe("HTTP APIs");
    expect(last.fixes!.items.map((f) => f.kind)).toEqual(["lines", "gap"]);
  });

  it("never touches your CV file", async () => {
    const { draft } = await suggest(addDraft());
    const file = readFileSync(path.join(dir, "cv.json"), "utf8");
    await revise(draft, [indexOf(draft, "term")]);
    expect(readFileSync(path.join(dir, "cv.json"), "utf8")).toBe(file);
  });

  it("doesn't use up the day's automatic drafts", async () => {
    const { draft } = await suggest(addDraft());
    const before = draftsToday(db);
    await revise(draft, [indexOf(draft, "words")]);
    expect(draftsToday(db)).toBe(before);
  });

  it("makes one draft even if it's picked up again after a restart", async () => {
    const { draft } = await suggest(addDraft());
    const run = await revise(draft, [indexOf(draft, "words")]);
    db.update(runs).set({ status: "queued" }).where(eq(runs.id, run.id)).run();
    await tick(db, { revise: reviseHandler({ compile, draftsDir }) });
    expect(db.select().from(drafts).all()).toHaveLength(2);
    expect(db.select().from(runs).where(eq(runs.id, run.id)).get()).toMatchObject({ summary: "Already made" });
  });

  it("ignores a place that's no suggestion, or one you can't tick", async () => {
    const { draft } = await suggest(addDraft());
    expect((await revise(draft, [99, indexOf(draft, "gap")])).summary).toBe("No fixes to apply");
    expect(db.select().from(drafts).all()).toHaveLength(1);
  });

  it("keeps the draft when LaTeX fails, and says why", async () => {
    const { draft } = await suggest(addDraft());
    const { LatexError } = await import("@/draft/latex");
    compile.mockRejectedValueOnce(new LatexError("pdflatex could not build the PDF"));
    const run = await revise(draft, [indexOf(draft, "words")]);
    expect(run.status).toBe("done");
    const fixed = db.select().from(drafts).all()[1];
    expect(fixed.folder).toBeNull();
    expect(fixed.flags.at(-1)).toEqual({ check: "pdf", label: "The PDFs could not be built", evidence: "pdflatex could not build the PDF" });
  });
});

describe("Declining a suggestion", () => {
  it("keeps every suggestion's place, and can be undone", async () => {
    const { draft } = await suggest(addDraft());
    const place = indexOf(draft, "term");
    setFixDeclined(db, draft, place, true);
    const declined = getDraft(db, draft.id)!;
    expect(declined.fixes!.items.map((f) => f.kind)).toEqual(draft.fixes!.items.map((f) => f.kind));
    expect(declined.fixes!.items[place].declined).toBe(true);
    expect({ ...declined, fixes: null }).toEqual({ ...draft, fixes: null });

    setFixDeclined(db, declined, place, false);
    expect(getDraft(db, draft.id)!.fixes!.items[place].declined).toBe(false);
    setFixDeclined(db, declined, 99, true);
    expect(getDraft(db, draft.id)!.fixes!.items).toHaveLength(draft.fixes!.items.length);
  });

  it("is never applied, even if its place is sent", async () => {
    const { draft } = await suggest(addDraft());
    const words = indexOf(draft, "words");
    setFixDeclined(db, draft, words, true);
    expect((await revise(getDraft(db, draft.id)!, [words])).summary).toBe("No fixes to apply");
    expect(db.select().from(drafts).all()).toHaveLength(1);

    await revise(getDraft(db, draft.id)!, [words, indexOf(draft, "lines")]);
    const fixed = db.select().from(drafts).all()[1];
    expect(fixed.letter.paragraphs[0]).toContain(DASH);
    expect(fixed.cv.lines.acme).toEqual([1, 3, 5]);
    // It's still declined on the new draft.
    expect(fixed.fixes!.items.find((f) => f.kind === "words")?.declined).toBe(true);
  });

  it("doesn't come back when you ask again, and Claude is told about it", async () => {
    const { draft } = await suggest(addDraft());
    setFixDeclined(db, draft, indexOf(draft, "term"), true);
    const { draft: again, claude } = await suggest(getDraft(db, draft.id)!);

    expect(claude.mock.calls[0][1]).toContain("Declined:\n- Adding the term HTTP APIs");
    expect(again.fixes!.items.filter((f) => f.kind === "term")).toEqual([{ kind: "term", term: "HTTP APIs", group: "Back-End", proof: "REST APIs", declined: true }]);
    expect(again.fixes!.items.filter((f) => f.kind === "gap").map((f) => (f as { term: string }).term)).toEqual(["Kubernetes"]);
  });
});

describe("Agreeing that a flag needs no change", () => {
  const LEAVE: FixAnswer = { ...reply, rewrites: [], leave: [{ flag: 1, why: "It's fine here" }] };
  const DASH_LABEL = FLAGS[0].label;
  const labels = (draft: Draft) => draft.flags.map((f) => f.label);

  it("takes the flag off the draft and keeps every suggestion's place, and Undo puts it back", async () => {
    const { draft } = await suggest(addDraft(), fakeClaude(LEAVE));
    const place = indexOf(draft, "leave");

    setFlagCleared(db, draft, place, true);
    const cleared = getDraft(db, draft.id)!;
    expect(labels(cleared)).not.toContain(DASH_LABEL);
    expect(cleared.flags).toHaveLength(FLAGS.length - 1);
    expect(cleared.fixes!.items.map((f) => f.kind)).toEqual(draft.fixes!.items.map((f) => f.kind));
    expect(cleared.fixes!.items[place]).toMatchObject({ cleared: [FLAGS[0]] });
    expect({ ...cleared, fixes: null, flags: [] }).toEqual({ ...draft, fixes: null, flags: [] });

    setFlagCleared(db, cleared, place, false);
    const back = getDraft(db, draft.id)!;
    expect(labels(back).sort()).toEqual(FLAGS.map((f) => f.label).sort());
    expect(back.fixes!.items[place]).toEqual({ kind: "leave", flag: DASH_LABEL, why: "It's fine here" });
  });

  it("does nothing on a suggestion that isn't one, or twice over", async () => {
    const { draft } = await suggest(addDraft(), fakeClaude(LEAVE));
    setFlagCleared(db, draft, indexOf(draft, "words"), true);
    setFlagCleared(db, draft, indexOf(draft, "lines"), true);
    setFlagCleared(db, draft, 99, true);
    setFlagCleared(db, draft, indexOf(draft, "leave"), false);
    expect(getDraft(db, draft.id)).toEqual(draft);
  });

  it("stays cleared on the draft made from this one, though the checks find it again, and can still be undone there", async () => {
    const { draft } = await suggest(addDraft(), fakeClaude(LEAVE));
    setFlagCleared(db, draft, indexOf(draft, "leave"), true);
    await revise(getDraft(db, draft.id)!, [indexOf(draft, "lines")]);

    const fixed = getDraft(db, db.select().from(drafts).all()[1].id)!;
    expect(fixed.letter.paragraphs[0]).toContain(DASH);
    expect(labels(fixed)).not.toContain(DASH_LABEL);
    const place = indexOf(fixed, "leave");
    expect(fixed.fixes!.items[place]).toMatchObject({ cleared: [FLAGS[0]] });

    setFlagCleared(db, fixed, place, false);
    expect(labels(getDraft(db, fixed.id)!)).toContain(DASH_LABEL);
  });

  it("stays cleared when you ask again, and Claude isn't asked about it", async () => {
    const { draft } = await suggest(addDraft(), fakeClaude(LEAVE));
    setFlagCleared(db, draft, indexOf(draft, "leave"), true);
    const { draft: again, claude } = await suggest(getDraft(db, draft.id)!, fakeClaude({ ...reply, rewrites: [], lines: [], leave: [] }));

    expect(claude.mock.calls[0][1]).not.toContain(DASH_LABEL);
    expect(again.fixes!.items.filter((f) => f.kind === "leave")).toMatchObject([{ flag: DASH_LABEL, cleared: [FLAGS[0]] }]);
  });
});

describe("when fixes can be asked for", () => {
  it("is only on the latest draft of a job that isn't sent or dropped, with no fix under way", () => {
    const first = addDraft();
    const job = () => getJob(db, first.jobId)!;
    expect(canFix(db, first, job())).toBe(true);

    const id = queueRun(db, "fix", { draftId: first.id });
    expect(activeFix(db, first.id)?.id).toBe(id);
    expect(canFix(db, first, job())).toBe(false);
    takeNextRun(db);
    db.update(runs).set({ status: "done" }).where(eq(runs.id, id)).run();
    expect(canFix(db, first, job())).toBe(true);

    db.update(jobs).set({ sentAt: "2026-11-01T00:00:00.000Z" }).where(eq(jobs.id, first.jobId)).run();
    expect(canFix(db, first, job())).toBe(false);
    db.update(jobs).set({ sentAt: null, stage: "dropped" }).where(eq(jobs.id, first.jobId)).run();
    expect(canFix(db, first, job())).toBe(false);
    db.update(jobs).set({ stage: "drafted" }).where(eq(jobs.id, first.jobId)).run();

    const newer = getDraft(db, saveDraft(db, { ...first, id: undefined, fixedFrom: first.id }))!;
    expect(canFix(db, first, job())).toBe(false);
    expect(canFix(db, newer, job())).toBe(true);
  });
});
