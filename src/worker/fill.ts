/**
 * The "fill" run: fills one page of a job's application form in the apply browser, with a draft's files and
 * words. It opens the form in a new tab (open), or fills the tab you're on, or a tab it filled before. Then it
 * reads the fields, plans what your files and saved answers cover, asks Claude once about the rest, types it
 * all in, checks what stuck and outlines every field: green, amber or red. It never clicks a button or a
 * link (but a SuccessFactors attach tile's "+", which only opens its file popup), so it can't send the form:
 * you read it and press Submit yourself. It connects to the browser for this
 * run only: a connection covers every tab, and whatever else you do in that browser, such as LinkedIn, stays yours.
 */
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import type { ClaudeRunner } from "@/claude/cli";
import { applyBrowser, currentPage, pageById, targetIdOf } from "@/apply/tabs";
import { fillField, hasChallenge, outline, readForm, readValues, type PageField } from "@/apply/form";
import { optionFor, planFill, type FormField, type Planned } from "@/apply/plan";
import { FillAnswer, fillPrompt, fillSystem } from "@/apply/prompt";
import { letterText } from "@/draft/letter";
import { getDraft, listAnswers } from "@/db/drafts";
import { saveFill } from "@/db/fills";
import { getJob } from "@/db/jobs";
import { notify } from "@/db/notifications";
import { mergeParams } from "@/db/runs";
import type { FilledField } from "@/db/schema";
import { getSetting } from "@/db/settings";
import { draftPdf } from "@/draft/folder";
import { draftPosting } from "@/draft/prompt";
import { writingFlags } from "@/draft/review";
import { isLinkedIn } from "@/lib/text";
import { loadCv, loadProfile } from "@/profile/load";
import type { Handler } from "./loop";

export const FillParams = z.object({
  draftId: z.number().int().positive(),
  /** Open the job's form in a new tab first; otherwise fill the tab you're on (or `targetId`). */
  open: z.boolean().default(false),
  targetId: z.string().optional(),
});

export interface FillDeps {
  runner?: ClaudeRunner;
  /** A new connection to the browser to fill in, and its port; the tests pass a throwaway one. The run closes it. */
  browser?: () => Promise<Browser>;
  port?: number;
  /** Asks freehire where its redirect leads; the tests pass a fake. */
  fetcher?: typeof fetch;
}

const FREEHIRE_GO = "https://freehire.me/api/v1/go/";

/**
 * Where a job's link leads: a freehire redirect is asked, without following it, where it goes (that counts as one
 * click on the posting: yours, as you are applying); any other link is where it says. So the app knows before
 * opening anything whether the posting is on LinkedIn, and can open a Lever or Ashby form directly.
 */
export async function postingDestination(url: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (!url.startsWith(FREEHIRE_GO)) return url;
  const res = await fetcher(url, { redirect: "manual", headers: { "User-Agent": "job-hunt-app (a personal job search)" }, signal: AbortSignal.timeout(20_000) });
  const to = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && to) return new URL(to, url).toString();
  throw new Error("freehire didn't say where this posting is: open it from the job page and press Fill the page I'm on.");
}

/** The page that holds the form: Lever's /apply, Ashby's /application, otherwise the posting itself. */
export function formUrl(url: string): string {
  const u = new URL(url);
  const add = (part: string) => {
    if (!u.pathname.replace(/\/$/, "").endsWith(`/${part}`)) u.pathname = `${u.pathname.replace(/\/$/, "")}/${part}`;
  };
  if (/(^|\.)lever\.co$/.test(u.hostname)) add("apply");
  if (u.hostname === "jobs.ashbyhq.com") add("application");
  return u.toString();
}


const CHOICES = ["select", "radio", "checkbox", "combobox"];

/** Claude's answer for one field, checked: a choice must be one of the options. */
function fromClaude(f: FormField, a: FillAnswer["fields"][number] | undefined): Planned {
  if (!a) return { value: null, colour: "red", note: "Claude didn't answer it: yours to fill" };
  if (a.how === "unknown" || a.value === null || (Array.isArray(a.value) && !a.value.length)) {
    return { value: null, colour: "red", note: "Needs a fact your profile doesn't give: yours to answer" };
  }
  let value: string | string[] = a.value;
  if (CHOICES.includes(f.kind) && f.options?.length) {
    const pick = (v: string) => (f.options!.includes(v) ? v : optionFor(v, f.options!));
    const picked = (Array.isArray(value) ? value : [value]).map(pick);
    if (picked.some((p) => p === null)) return { value: null, colour: "red", note: "Claude's choice isn't one of the options: yours to pick" };
    value = f.multiple ? (picked as string[]) : picked[0]!;
  }
  if (a.how === "fact") return { value, colour: "amber", note: "Chosen by Claude from your profile: check it", savable: true };
  const flags = writingFlags([Array.isArray(value) ? value.join(" ") : value]);
  return {
    value,
    colour: "amber",
    note: `Written by Claude: read it${flags.length ? `. Writing check: ${flags.map((x) => x.label.toLowerCase()).join(", ")}` : ""}`,
    savable: true,
  };
}

const shown = (f: PageField, p: Planned): string | null => {
  if (p.value === null) return null;
  if (f.kind === "file") return path.basename(String(p.value));
  return Array.isArray(p.value) ? p.value.join("; ") : p.value;
};

const LINKEDIN_OPENED = "The posting is on LinkedIn: nothing opened or filled. Easy Apply is yours; a company form you click through to can be filled";
const LINKEDIN =
  "This is LinkedIn: Easy Apply is yours to do. If the job applies on the company's own site, click through to its form in this window, then press Fill the page I'm on.";

/** One fill, on a browser the caller is connected to. */
function fillOn(browser: Browser, deps: FillDeps): Handler {
  return async ({ db, run, progress }) => {
    const p = FillParams.parse(run.params);
    const draft = getDraft(db, p.draftId);
    const job = draft && getJob(db, draft.jobId);
    if (!draft || !job) throw new Error("That draft no longer exists.");

    progress(0, 4, "Opening the form");
    let page: Page | null;
    if (p.open) {
      const target = await postingDestination(job.url, deps.fetcher);
      // A posting on LinkedIn: the app doesn't open it (Easy Apply is yours).
      if (isLinkedIn(target)) {
        saveFill(db, { jobId: job.id, draftId: draft.id, runId: run.id, targetId: null, url: target, fields: [], note: LINKEDIN });
        notify(db, { kind: "form", title: `Form at ${job.company}`, body: LINKEDIN_OPENED, href: `/review/${draft.id}` });
        return LINKEDIN_OPENED;
      }
      page = await (browser.contexts()[0] ?? (await browser.newContext())).newPage();
      await page.goto(formUrl(target), { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
    } else {
      page = p.targetId ? await pageById(browser, p.targetId) : await currentPage(browser, deps.port);
    }
    if (!page) throw new Error(p.targetId ? "That form's tab was closed. Open the form again." : "No tab to fill: open the form in the apply browser first.");
    await page.bringToFront();
    const targetId = await targetIdOf(page);
    mergeParams(db, run.id, { targetId });
    const url = page.url();
    const record = (fields: FilledField[], note: string | null) => saveFill(db, { jobId: job.id, draftId: draft.id, runId: run.id, targetId, url, fields, note });
    /** The run's summary, also said in a notification: several forms fill while you do something else. */
    const said = (summary: string) => {
      notify(db, { kind: "form", title: `Form at ${job.company}`, body: summary, href: `/review/${draft.id}` });
      return summary;
    };

    if (isLinkedIn(url)) {
      record([], LINKEDIN);
      return said("LinkedIn page: nothing filled. Easy Apply is yours; a company form you click through to can be filled");
    }

    progress(1, 4, "Reading the form");
    const fields = await readForm(page);
    const challenge = hasChallenge(page) ? "A CAPTCHA or bot check is on the page: solve it yourself before you submit." : null;
    if (!fields.length) {
      record([], "No form fields on this page. If it shows the job, press the site's own Apply button, then Fill the page I'm on.");
      return said("No form fields on this page");
    }
    const passwords = fields.filter((f) => f.kind === "password");
    if (passwords.length && fields.length - passwords.length <= 3) {
      record(
        fields.map((f) => ({ label: f.label, kind: f.kind, required: f.required, value: null, colour: "red", note: "Sign in yourself" })),
        "This page asks you to sign in or create an account. Do that yourself in the apply browser, then press Fill the page I'm on.",
      );
      return said("A sign-in page: nothing filled. Sign in yourself, then fill again");
    }

    const cv = loadCv();
    const answers = listAnswers(db).map(({ question, answer }) => ({ question, answer }));
    const { planned, leftovers } = planFill(fields, {
      cv,
      answers,
      letter: letterText(draft.letter, cv.name),
      draftAnswers: draft.answers,
      files: { cv: draft.folder ? draftPdf(draft.folder, "cv") : null, letter: draft.folder ? draftPdf(draft.folder, "letter") : null },
    });

    if (leftovers.length) {
      progress(2, 4, `Asking Claude about ${leftovers.length} question${leftovers.length === 1 ? "" : "s"}`);
      const answer = await askAI(
        db,
        {
          task: "fill", purpose: "fill",
          system: fillSystem(loadProfile(), cv, answers, candidateOf(db)),
          prompt: fillPrompt(job, draftPosting(job), leftovers),
          schema: FillAnswer,
          model: getSetting(db, "fillModel"),
          effort: getSetting(db, "fillEffort") ?? undefined,
          runId: run.id,
        },
        deps.runner,
      );
      const byNumber = new Map(answer.fields.map((a) => [a.n, a]));
      leftovers.forEach((f, i) => planned.set(f.n, fromClaude(f, byNumber.get(i + 1))));
    }

    progress(3, 4, "Filling the form");
    // Files first: some sites fill the form from the CV you attach, and the app's answers then go over theirs.
    const order = [...fields.filter((f) => f.kind === "file"), ...fields.filter((f) => f.kind !== "file")];
    for (const f of order) {
      const plan = planned.get(f.n)!;
      if (plan.value === null || plan.note === "Already filled on the page") continue;
      try {
        await fillField(f, plan.value);
        if (f.kind === "file") await new Promise((r) => setTimeout(r, 1500));
      } catch (err) {
        planned.set(f.n, { value: null, colour: "red", note: `Couldn't fill it (${(err as Error).message.split("\n")[0].slice(0, 80)}): yours to fill` });
      }
    }
    const now = await readValues(fields, Object.fromEntries(fields.filter((f) => f.kind === "file").map((f) => [f.n, shown(f, planned.get(f.n)!)])));
    for (const f of fields) {
      const plan = planned.get(f.n)!;
      if (plan.value !== null && !now.get(f.n)) planned.set(f.n, { ...plan, colour: "red", note: "The page didn't keep it: fill it yourself" });
    }
    await outline(fields, planned);
    await page.bringToFront();

    const report: FilledField[] = fields.map((f) => {
      const plan = planned.get(f.n)!;
      return { label: f.label || "(no label)", kind: f.kind, required: f.required, value: shown(f, plan), colour: plan.colour, note: plan.note, ...(plan.savable ? { savable: true } : {}) };
    });
    record(report, challenge);
    const count = (c: FilledField["colour"]) => report.filter((r) => r.colour === c).length;
    const parts = [`${count("green") + count("amber")} of ${report.length} fields filled: ${count("amber")} to read, ${count("red")} for you`];
    if (challenge) parts.push("A CAPTCHA is on the page: solve it before you submit");
    return said(parts.join(". "));
  };
}

export function fillHandler(deps: FillDeps = {}): Handler {
  return async (context) => {
    const browser = await (deps.browser ?? applyBrowser)();
    try {
      return await fillOn(browser, deps)(context);
    } finally {
      // Ending the connection leaves the browser, its tabs and the filled form as they are.
      await browser.close().catch(() => undefined);
    }
  };
}
