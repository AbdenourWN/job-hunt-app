import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { acceptSuggestion, applications, dismissSuggestion, removeStep } from "@/db/applications";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { drafts, emails, jobs, notifications, runs } from "@/db/schema";
import { getSetting, setSetting } from "@/db/settings";
import { tick } from "@/worker/loop";
import { mailHandler } from "@/worker/mail";
import { GMAIL_SCOPE, startConnect } from "./google";
import { mailQuery } from "./match";

let db: AppDb;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

/** A job you sent, with a draft whose letter names the company. */
function sent(title: string, company: string, sentAt = daysAgo(3)) {
  const id = db.insert(jobs).values({ key: `${company}|${title}|pt`, source: "web", sourceId: title, url: `https://example.com/${title}`, title, company, stage: "drafted", sentAt }).returning({ id: jobs.id }).get().id;
  db.insert(drafts).values({ jobId: id, cv: { summary: "", lines: {}, skills: {} }, letter: { company, role: title, greeting: "Dear team,", paragraphs: [] }, answers: [], keywords: [], folder: null, flags: [], model: "test" }).run();
  return id;
}

interface FakeMail {
  id: string;
  from: string;
  subject: string;
  text: string;
  at?: string;
}

/** Google, faked: the token endpoint, a Gmail search that returns these messages, and each message. */
function fakeGoogle(mails: FakeMail[], opts: { expired?: boolean } = {}) {
  const searches: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.href === "https://oauth2.googleapis.com/token") {
      if (opts.expired) return json({ error: "invalid_grant" }, 400);
      const form = new URLSearchParams(init?.body as URLSearchParams);
      return form.get("grant_type") === "authorization_code" ? json({ access_token: "at", refresh_token: "rt-new", scope: GMAIL_SCOPE }) : json({ access_token: "at" });
    }
    if (url.pathname.endsWith("/profile")) return json({ emailAddress: "test.person@example.com" });
    if (url.pathname.endsWith("/messages")) {
      searches.push(url.searchParams.get("q")!);
      return json({ messages: mails.map((m) => ({ id: m.id, threadId: `t-${m.id}` })) });
    }
    const m = mails.find((x) => url.pathname.endsWith(`/messages/${x.id}`));
    if (!m) return json({}, 404);
    return json({
      id: m.id,
      threadId: `t-${m.id}`,
      internalDate: String(Date.parse(m.at ?? daysAgo(1))),
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: m.from },
          { name: "Subject", value: m.subject },
        ],
        parts: [{ mimeType: "text/plain", body: { data: Buffer.from(m.text).toString("base64url") } }],
      },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { searches, fetchMock };
}

/** A fake Claude that sorts each email by its subject, the way the real one is asked to. */
const fakeClaude = (pick?: (n: number, about: number[]) => number | null) =>
  vi.fn<ClaudeRunner>(async (_args, prompt) => {
    const blocks = prompt.split('<email n="').slice(1);
    const answers = blocks.map((b) => {
      const n = Number(b.slice(0, b.indexOf('"')));
      const about = [...(/Could be about: (.*)/.exec(b)?.[1] ?? "").matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
      const subject = /Subject: (.*)/.exec(b)?.[1] ?? "";
      const application = pick ? pick(n, about) : about[0];
      if (/thank you for applying/i.test(subject)) return { n, application, kind: "confirmation", day: null, summary: "Confirms the application arrived" };
      if (/interview/i.test(subject)) return { n, application, kind: "interview", day: "2026-11-12", summary: "Invites you to a first call on 12 November" };
      return { n, application: null, kind: "unrelated", day: null, summary: "A newsletter" };
    });
    return {
      json: { type: "result", subtype: "success", is_error: false, structured_output: { emails: answers }, total_cost_usd: 0.01, usage: { input_tokens: 2000, output_tokens: 120 } },
      output: "",
      code: 0,
      durationMs: 2000,
    };
  });

async function check(runner: ClaudeRunner) {
  const id = queueRun(db, "mail");
  await tick(db, { mail: mailHandler({ runner }) });
  return db.select().from(runs).where(eq(runs.id, id)).get()!;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-gmail-"));
  writeFileSync(path.join(dir, "google-oauth.json"), JSON.stringify({ clientId: "test-client.apps.googleusercontent.com", clientSecret: "test-secret" }));
  process.env.JOB_HUNT_GOOGLE_OAUTH = path.join(dir, "google-oauth.json");
  setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: daysAgo(1) });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a Gmail check", () => {
  it("searches for the companies you applied to, in mail that reads like hiring mail, since the first application", () => {
    sent("Junior Backend Engineer", "Acme", "2026-10-20T10:00:00Z");
    sent("Frontend Developer", "Globex Systems", "2026-10-28T10:00:00Z");
    expect(mailQuery(applications(db), new Date("2026-11-02T10:00:00Z"))).toBe(
      'after:2026/10/18 -in:sent -in:chats -in:spam -in:trash ("globex systems" OR "acme") ("application" OR "applying" OR "applied" OR "apply" OR "interview" OR "candidate" OR "candidacy" OR "position" OR "role" OR "unfortunately" OR "offer" OR "recruiter" OR "recruitment" OR "hiring" OR "next steps" OR "candidature" OR "bewerbung")',
    );
  });

  it("shows a confirmation as Applied, makes an interview a suggestion, asks nothing about mail that names no application, and never asks twice", async () => {
    const acme = sent("Junior Backend Engineer", "Acme");
    const globex = sent("Frontend Developer", "Globex");
    const { searches } = fakeGoogle([
      { id: "m1", from: "Acme Careers <no-reply@acme.example>", subject: "Thank you for applying to Acme", text: "We received your application for Junior Backend Engineer." },
      { id: "m2", from: "Test Recruiter <recruiting@globex.example>", subject: "Interview for the Frontend Developer role", text: "Hello, could you do a first call with Globex on 12 November 2026?" },
      { id: "m3", from: "Jobs Weekly <news@jobs.example>", subject: "New roles this week", text: "Initech is hiring, apply now." },
      { id: "m4", from: "Acme <news@acme.example>", subject: "Acme product news", text: "Our new application for teams is here." },
    ]);
    const claude = fakeClaude();

    const run = await check(claude);
    expect(run).toMatchObject({ status: "done", summary: "4 new emails: 1 confirmation (Applied), 1 suggestion to look at, 2 not about your applications" });
    expect(searches).toHaveLength(1);
    expect(claude).toHaveBeenCalledOnce();
    // The newsletter that names no company you applied to never reached Claude.
    expect(claude.mock.calls[0][1]).not.toContain("Initech");

    const [a, g] = [acme, globex].map((id) => applications(db).find((x) => x.job.id === id)!);
    expect(a).toMatchObject({ stage: "applied", pending: [] });
    expect(g.stage).toBe("sent");
    expect(g.pending).toHaveLength(1);
    expect(g.pending[0]).toMatchObject({ kind: "interview", day: "2026-11-12", summary: "Invites you to a first call on 12 November", status: "pending" });
    // Kept: who, what and when, never the text.
    expect(Object.keys(db.select().from(emails).get()!)).not.toContain("text");

    // The same emails again: nothing new, no Claude request.
    expect((await check(claude)).summary).toBe("No new emails about your applications");
    expect(claude).toHaveBeenCalledOnce();

    // One notification for each email about an application, and none for the same emails again.
    expect(db.select().from(notifications).all()).toMatchObject([
      { kind: "mail", title: "Acme confirmed your application", href: `/jobs/${acme}#application` },
      { kind: "mail", title: "Globex: an interview", body: "Invites you to a first call on 12 November", href: `/jobs/${globex}#application` },
    ]);

    // Accepting moves it, with the day and the line; taking the step out makes it a suggestion again; dismissing drops it.
    acceptSuggestion(db, g.pending[0].id);
    const moved = applications(db).find((x) => x.job.id === globex)!;
    expect(moved).toMatchObject({ stage: "interview", pending: [] });
    expect(moved.steps[0]).toMatchObject({ stage: "interview", day: "2026-11-12", note: "Invites you to a first call on 12 November", emailId: g.pending[0].id });
    removeStep(db, moved.steps[0].id);
    expect(applications(db).find((x) => x.job.id === globex)!).toMatchObject({ stage: "sent", pending: [{ id: g.pending[0].id }] });
    dismissSuggestion(db, g.pending[0].id);
    expect(applications(db).find((x) => x.job.id === globex)!.pending).toEqual([]);
  });

  it("lets Claude pick only an application the email names", async () => {
    sent("Junior Backend Engineer", "Acme");
    sent("Frontend Developer", "Globex");
    fakeGoogle([{ id: "m1", from: "Acme Careers <no-reply@acme.example>", subject: "Thank you for applying", text: "Your application to Acme arrived." }]);
    // Claude names the other application, which the email doesn't name: the email is about none.
    await check(fakeClaude((_n, about) => (about[0] === 1 ? 2 : 1)));
    expect(db.select().from(emails).get()).toMatchObject({ kind: "unrelated", jobId: null });
    expect(applications(db).map((a) => a.stage)).toEqual(["sent", "sent"]);
  });

  it("says to reconnect when Google no longer takes the connection, and then doesn't try again", async () => {
    sent("Junior Backend Engineer", "Acme");
    const { fetchMock } = fakeGoogle([], { expired: true });
    const run = await check(fakeClaude());
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/reconnect it in Settings/);
    expect(getSetting(db, "gmail")?.expired).toBe(true);
    const calls = fetchMock.mock.calls.length;
    expect((await check(fakeClaude())).status).toBe("failed");
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

describe("connecting Gmail", () => {
  it("asks Google for read-only access, and keeps the token Google's answer gives", async () => {
    const { fetchMock } = fakeGoogle([]);
    const connected = vi.fn();
    const auth = new URL(await startConnect(connected));
    const p = auth.searchParams;
    expect(auth.origin + auth.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect({ scope: p.get("scope"), method: p.get("code_challenge_method"), access: p.get("access_type") }).toEqual({ scope: GMAIL_SCOPE, method: "S256", access: "offline" });
    expect(p.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // Your browser comes back from Google: first with a wrong state (ignored), then the real answer.
    const visit = (query: string) =>
      new Promise<{ status: number; body: string }>((resolve) =>
        get(`${p.get("redirect_uri")}/?${query}`, (res) => {
          let body = "";
          res.on("data", (c) => (body += c)).on("end", () => resolve({ status: res.statusCode!, body }));
        }),
      );
    expect((await visit("code=x&state=wrong")).status).toBe(404);
    const page = await visit(`code=one-time&state=${p.get("state")}`);
    expect(page.body).toContain("Gmail is connected");
    expect(connected).toHaveBeenCalledWith({ refreshToken: "rt-new", email: "test.person@example.com" });

    // The code was traded with the secret half of the challenge.
    const form = new URLSearchParams(fetchMock.mock.calls.find((c) => String(c[0]).endsWith("/token"))![1]!.body as URLSearchParams);
    expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(p.get("code_challenge"));
    expect(form.get("code")).toBe("one-time");
  });
});
