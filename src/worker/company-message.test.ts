import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { appliedFlags, companyFacts, companyMessagePrompt } from "@/contacts/company-message";
import { getCompany } from "@/db/companies";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { contactsOfCompany, saveContactSearch } from "@/db/contacts";
import { queueRun } from "@/db/runs";
import { companies, notifications, runs } from "@/db/schema";
import { tick } from "./loop";
import { companyMessageHandler } from "./message";

let db: AppDb;
let dir: string;

const CV = {
  name: "Test Person",
  headline: "Software Engineer",
  contact: { location: "Testville", phone: "+00 000", email: "test@example.com", links: [] },
  summaries: { backend: "Backend developer." },
  skills: [{ label: "Languages", items: ["TypeScript"] }],
  experience: [],
  projects: [],
  education: [],
  languages: ["English"],
  softSkills: [],
};

const texts = (first: string, extra: Partial<Record<string, string>> = {}) => ({
  subject: "Graduate developer interested in Acme",
  email: `Hi ${first},\n\nAcme builds payment software for small shops. I'm a graduate software engineer in Testville and I build web apps.\n\nBest regards,\nTest Person`,
  note: `Hi ${first}, graduate developer in Testville, interested in Acme's payment software. I'd like to connect.`,
  followUp: `Hi ${first}, thanks for connecting. I'm a graduate developer interested in Acme.`,
  referral: "",
  ...extra,
});

const fakeClaude = () =>
  vi.fn<ClaudeRunner>(async () => ({
    json: {
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 0.05,
      usage: {},
      structured_output: { people: [{ n: 1, ...texts("Paula") }, { n: 2, ...texts("Kai", { email: "Hi Kai,\n\nI applied last week to Acme.\n\nBest regards,\nTest Person", referral: "Hi Kai, thanks for your answer. Would you refer me?" }) }] },
    },
    output: "",
    code: 0,
    durationMs: 20_000,
  }));

function acme() {
  return db
    .insert(companies)
    .values({
      country: "nl",
      name: "Acme",
      key: "acme",
      source: "jobs",
      website: "acme.example",
      summary: "Acme builds payment software for small shops.",
      devEvidence: "3 open backend roles",
      roles: [{ title: "Graduate Backend Engineer", url: "https://jobs.example/1", location: "Amsterdam" }],
      roleCount: 1,
      sponsor: "register",
      registerName: "Acme B.V.",
    })
    .returning({ id: companies.id })
    .get().id;
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  writeFileSync(path.join(dir, "profile.md"), "Test Person, graduate software engineer in Testville. Needs visa sponsorship.", "utf8");
  writeFileSync(path.join(dir, "cv.json"), JSON.stringify(CV), "utf8");
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("messages to people at a company", () => {
  it("tells Claude what the research found, the open role and that the company is a registered sponsor", () => {
    const company = getCompany(db, acme())!;
    expect(companyFacts(company)).toBe(
      "Acme, in the Netherlands, acme.example.\nWhat it does: Acme builds payment software for small shops.\nIts people in the candidate's field: 3 open backend roles\nOpen roles in the candidate's field on its job board: Graduate Backend Engineer (Amsterdam)\nIt is on the IND register of recognised sponsors (as Acme B.V.): it can sponsor work visas.",
    );
    expect(companyMessagePrompt(company, [{ name: "Kai Example", role: "Developer", kind: "team member", why: null, about: "Backend, Go." }])).toContain("[1] Kai Example, Developer (team member). About them: Backend, Go.");
  });

  it("flags a message that says you applied: there's no application", () => {
    expect(appliedFlags(texts("Paula"))).toEqual([]);
    expect(appliedFlags({ ...texts("Kai"), email: "Hi Kai, I applied last week." })[0].label).toBe("It says you applied or wrote before: there's no application at this company");
  });

  it("writes for everyone found, keeps a referral for a developer only, and flags what's wrong", async () => {
    const id = acme();
    const person = (name: string, kind: "recruiter" | "team member") => ({ name, role: kind === "recruiter" ? "Talent Lead" : "Developer", kind, sourceUrl: "https://acme.example/team", check: "page" as const, linkedinUrl: null, mayHaveLeft: false, why: null });
    saveContactSearch(db, { companyId: id }, null, { website: "acme.example", websiteChecked: true, emails: [], thrown: [], people: [person("Paula Sample", "recruiter"), person("Kai Example", "team member")] }, null);
    const claude = fakeClaude();
    queueRun(db, "company-message", { companyId: id });
    await tick(db, { "company-message": companyMessageHandler(claude) });

    expect(db.select().from(runs).get()?.error ?? null).toBeNull();
    expect(claude.mock.calls[0][1]).toContain("Open roles in the candidate's field on its job board: Graduate Backend Engineer");
    const [paula, kai] = contactsOfCompany(db, id)!.people;
    expect(paula.messages).toMatchObject({ subject: "Graduate developer interested in Acme", referral: "" });
    expect(paula.messages?.flags).toEqual([]);
    expect(kai.messages?.referral).toBe("Hi Kai, thanks for your answer. Would you refer me?");
    expect(kai.messages?.flags.map((f) => f.label)).toContain("It says you applied or wrote before: there's no application at this company");
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "2 people written to" });
    expect(db.select().from(notifications).get()).toMatchObject({ title: "Messages ready for Acme", href: `/companies/${id}#people` });
  });
});
