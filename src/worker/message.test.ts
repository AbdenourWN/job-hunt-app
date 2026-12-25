import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import type { MessageAnswer } from "@/contacts/message";
import { addStep } from "@/db/applications";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { contactsOf, saveContactSearch } from "@/db/contacts";
import { markSent } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { claudeCalls, jobs, notifications, runs } from "@/db/schema";
import { testCv } from "@/draft/fakes";
import { tick } from "./loop";
import { messageHandler } from "./message";

let db: AppDb;
let dir: string;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer.", "utf8");
  writeFileSync(path.join(dir, "cv.json"), JSON.stringify(testCv()), "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

const person = (name: string, kind: "recruiter" | "team member" = "recruiter") => ({ name, role: kind === "recruiter" ? "Recruiter" : "Engineer", kind, sourceUrl: "https://acme.com/team", check: "page" as const, linkedinUrl: null, mayHaveLeft: false, why: null });

/** A sent application at Acme with these people found for it. */
function application(names: string[], kind: "recruiter" | "team member" = "recruiter") {
  const jobId = db.insert(jobs).values({ key: "acme|backend|de", source: "web", sourceId: "1", url: "https://jobs.example.com/acme/1", title: "Backend Engineer", company: "Acme", stage: "drafted", description: "Our platform team builds APIs." }).returning({ id: jobs.id }).get().id;
  markSent(db, jobId, true);
  saveContactSearch(db, jobId, null, { website: "acme.com", websiteChecked: true, emails: [], thrown: [], people: names.map((n) => person(n, kind)) }, null);
  return jobId;
}

const texts = (first: string) => ({
  subject: "Backend Engineer application",
  email: `Hi ${first},\n\nI applied for the Backend Engineer role recently. I built a web service at Acme & Co.\n\nBest regards,\nTest Person`,
  note: `Hi ${first}, I applied for the Backend Engineer role at Acme and would like to connect.`,
  followUp: `Hi ${first}, thanks for connecting. I can share more about my backend work.`,
  referral: "",
});

const referral = (first: string) => `Hi ${first}, thanks for your answer. I applied for the Backend Engineer role. Would you be open to referring me? A no is fine.`;

const fakeClaude = (answer: MessageAnswer) =>
  vi.fn<ClaudeRunner>(async () => ({
    json: { type: "result", subtype: "success", is_error: false, structured_output: answer, total_cost_usd: 0.05, usage: { input_tokens: 4000, output_tokens: 600 } },
    output: "",
    code: 0,
    durationMs: 30_000,
  }));

describe("the message run", () => {
  it("writes everyone's texts in one request with no tools, checks them, and tells you", async () => {
    const jobId = application(["Dana Tester", "Kai Example"]);
    const claude = fakeClaude({ people: [{ n: 1, ...texts("Dana"), referral: referral("Dana") }, { n: 2, ...texts("Kai"), followUp: "Thanks for connecting. Could you refer me?" }] });
    const id = queueRun(db, "message", { jobId });

    await tick(db, { message: messageHandler(claude) });

    const [args, prompt] = claude.mock.calls[0];
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(prompt).toContain("[1] Dana Tester, Recruiter (recruiter).");
    expect(prompt).toContain("[2] Kai Example, Recruiter (recruiter).");
    const [dana, kai] = contactsOf(db, jobId)!.people;
    expect(dana.messages).toMatchObject({ ...texts("Dana"), flags: [], editedAt: null });
    expect(kai.messages!.flags.map((f) => f.label)).toEqual(["The LinkedIn message doesn't greet Kai by name", "It asks for a referral before they replied: keep that for the referral ask"]);
    expect(db.select().from(runs).where(eq(runs.id, id)).get()).toMatchObject({ status: "done", summary: "2 people written to" });
    expect(db.select().from(claudeCalls).get()).toMatchObject({ purpose: "message", ok: true });
    expect(db.select().from(notifications).get()).toMatchObject({ kind: "contacts", title: "Messages ready for Acme", href: `/jobs/${jobId}#contacts` });
  });

  it("keeps a team member's referral ask (a recruiter's is dropped, above)", async () => {
    const jobId = application(["Kai Example"], "team member");
    queueRun(db, "message", { jobId });
    await tick(db, { message: messageHandler(fakeClaude({ people: [{ n: 1, ...texts("Kai"), referral: referral("Kai") }] })) });
    expect(contactsOf(db, jobId)!.people[0].messages).toMatchObject({ referral: referral("Kai"), flags: [] });
  });

  it("says who is missing from Claude's answer, and a new search keeps the texts of people found again", async () => {
    const jobId = application(["Dana Tester", "Kai Example"]);
    queueRun(db, "message", { jobId });
    await tick(db, { message: messageHandler(fakeClaude({ people: [{ n: 1, ...texts("Dana") }] })) });
    expect(db.select().from(runs).get()!.summary).toBe("1 person written to; 1 missing from Claude's answer");

    saveContactSearch(db, jobId, null, { website: "acme.com", websiteChecked: true, emails: [], thrown: [], people: [person("Dana Tester"), person("Lee Sample")] }, null);
    const [dana, lee] = contactsOf(db, jobId)!.people;
    expect(dana.messages?.subject).toBe("Backend Engineer application");
    expect(lee.messages).toBeNull();
  });

  it("asks Claude nothing with nobody to write to, or for a rejected application", async () => {
    const claude = fakeClaude({ people: [] });
    const empty = application([]);
    queueRun(db, "message", { jobId: empty });
    await tick(db, { message: messageHandler(claude) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "failed", error: "There's nobody to write to yet: Find a contact first." });

    db.delete(runs).run();
    db.delete(jobs).run();
    const rejected = application(["Dana Tester"]);
    addStep(db, rejected, { stage: "rejected", note: null, day: null });
    queueRun(db, "message", { jobId: rejected });
    await tick(db, { message: messageHandler(claude) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "failed", error: "Only an application you sent, not rejected, has people to write to." });
    expect(claude).not.toHaveBeenCalled();
  });
});
