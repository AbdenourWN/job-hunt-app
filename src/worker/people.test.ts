import { testCandidate } from "@/candidate/fakes";
import { setSetting } from "@/db/settings";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { findGithubOrg, githubOrgIn, githubPeople, teamLink } from "@/companies/people";
import { getCompany } from "@/db/companies";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { contactsOf, contactsOfCompany, saveContactSearch } from "@/db/contacts";
import { queueRun } from "@/db/runs";
import { companies, jobs, notifications, runs } from "@/db/schema";
import { MustWait } from "@/lib/must-wait";
import { Pacer } from "@/lib/pacer";
import { tick } from "./loop";
import { peopleHandler } from "./people";

let db: AppDb;
const pacer = new Pacer(0, 0);

const SITE: Record<string, string | object> = {
  "https://acme.example/": `<h1>Acme</h1><a href="/about">About</a><a href="/team">Our team</a><a href="https://github.com/acme-dev">GitHub</a>`,
  "https://acme.example/team": `<h2>Our team</h2><p>Dana Tester, CTO. Paula Sample, Talent Lead.</p>`,
  "https://api.github.com/orgs/acme-dev/public_members?per_page=30": [{ login: "kai" }, { login: "robin" }, { login: "solo" }],
  "https://api.github.com/users/kai": { login: "kai", name: "Kai Example", bio: "Backend at Acme. Go and Postgres.", company: "@acme-dev", html_url: "https://github.com/kai" },
  "https://api.github.com/users/robin": { login: "robin", name: "Robin Doe", bio: null, company: "Globex", html_url: "https://github.com/robin" },
  "https://api.github.com/users/solo": { login: "solo", name: "Solo", bio: null, company: null, html_url: "https://github.com/solo" },
};

function web(pages: Record<string, string | object>, headers: Record<string, string> = {}) {
  return vi.fn(async (input: URL | string) => {
    const body = pages[input.toString()];
    if (body === undefined) return new Response("", { status: 404 });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers });
  }) as unknown as typeof fetch;
}

/** A fake Claude naming the CTO from the team page, a recruiter seen only on LinkedIn, and a name the page doesn't have. */
const fakeClaude = () =>
  vi.fn<ClaudeRunner>(async () => ({
    json: {
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 0.2,
      usage: {},
      structured_output: {
        people: [
          { name: "Dana Tester", role: "CTO", kind: "hiring manager", sourceUrl: "https://acme.example/team", linkedinUrl: null, current: "yes", about: "Leads the platform team.", why: "Leads engineering." },
          { name: "Paula Sample", role: "Talent Lead", kind: "recruiter", sourceUrl: "https://www.linkedin.com/in/paula-sample/", linkedinUrl: "https://www.linkedin.com/in/paula-sample/", current: "yes", about: "", why: "Hires engineers." },
          { name: "Made Up", role: "Engineer", kind: "team member", sourceUrl: "https://acme.example/team", linkedinUrl: null, current: "yes", about: "", why: "Engineer." },
        ],
        publishedEmails: [],
        notes: "Team page names the CTO.",
      },
    },
    output: "",
    code: 0,
    durationMs: 60_000,
  }));

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  setSetting(db, "jobPrefs", testCandidate);
});

describe("free places to find people", () => {
  it("finds the team page and the GitHub organisation a site links", () => {
    expect(teamLink(SITE["https://acme.example/"] as string, new URL("https://acme.example/"))?.toString()).toBe("https://acme.example/team");
    expect(githubOrgIn(`<a href="https://github.com/features">x</a><a href="https://github.com/acme-dev/api">repo</a>`)).toBe("acme-dev");
    expect(githubOrgIn(`<a href="https://github.com/login">x</a>`)).toBeNull();
  });

  it("finds an organisation through GitHub's search only when its website is the company's", async () => {
    const fetcher = web({
      "https://api.github.com/search/users?q=Acme%20type%3Aorg&per_page=3": { items: [{ login: "acme-games" }, { login: "acme-dev" }] },
      "https://api.github.com/orgs/acme-games": { blog: "https://acmegames.example" },
      "https://api.github.com/orgs/acme-dev": { blog: "acme.example" },
    });
    expect(await findGithubOrg("Acme", "acme.example", [], fetcher, pacer)).toBe("acme-dev");
    expect(await findGithubOrg("Acme", null, [], fetcher, pacer)).toBeNull();
  });

  it("keeps members with a full name who don't say they work elsewhere, never their email", async () => {
    const people = await githubPeople("Acme", "acme-dev", web(SITE), pacer);
    expect(people).toEqual([
      expect.objectContaining({ name: "Kai Example", kind: "team member", check: "github", about: "Backend at Acme. Go and Postgres.", githubUrl: "https://github.com/kai" }),
    ]);
    expect(JSON.stringify(people)).not.toContain("@");
  });

  it("waits when GitHub's hourly limit is spent", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000000000" } })) as unknown as typeof fetch;
    await expect(githubPeople("Acme", "acme-dev", fetcher, pacer)).rejects.toBeInstanceOf(MustWait);
  });
});

describe("the people run", () => {
  it("joins the team page, GitHub and the web search, keeps what the checks confirm, and moves the company on", async () => {
    const id = db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs", website: "acme.example", websiteChecked: true, stage: "researched" }).returning({ id: companies.id }).get().id;
    const claude = fakeClaude();
    queueRun(db, "people", { companyIds: [id] });
    await tick(db, { people: peopleHandler({ runner: claude, fetcher: web(SITE), gapMs: 0 }) });

    expect(claude.mock.calls[0][1]).toContain("Its team page (https://acme.example/team):\nOur team\n\nDana Tester, CTO.");
    const found = contactsOfCompany(db, id)!;
    expect(found.people.map((p) => [p.name, p.kind, p.check, p.about])).toEqual([
      ["Dana Tester", "hiring manager", "page", "Leads the platform team."],
      ["Paula Sample", "recruiter", "linkedin", null],
      ["Kai Example", "team member", "github", "Backend at Acme. Go and Postgres."],
    ]);
    expect(found.people.every((p) => p.companyId === id && p.jobId === null)).toBe(true);
    expect(found.search.thrown).toEqual([{ what: "Made Up", why: "their name isn't on the page Claude cited" }]);
    expect(getCompany(db, id)?.stage).toBe("people");
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "1 company searched: 3 people found" });
    expect(db.select().from(notifications).get()).toMatchObject({ title: "3 people to write to at Acme", href: `/companies/${id}#people` });
  });

  it("keeps a company's people and an application's apart", () => {
    const companyId = db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs" }).returning({ id: companies.id }).get().id;
    const jobId = db.insert(jobs).values({ key: "acme|dev|nl", source: "web", sourceId: "1", url: "https://jobs.example.com/1", title: "Developer", company: "Acme" }).returning({ id: jobs.id }).get().id;
    const none = { website: null, websiteChecked: false, emails: [], thrown: [] };
    const person = (name: string) => ({ name, role: "Engineer", kind: "team member" as const, sourceUrl: "https://acme.example/team", check: "page" as const, linkedinUrl: null, mayHaveLeft: false, why: null });
    saveContactSearch(db, jobId, null, { ...none, people: [person("Dana Tester")] }, null);
    saveContactSearch(db, { companyId }, null, { ...none, people: [person("Kai Example")] }, null);
    expect(contactsOf(db, jobId)?.people.map((p) => p.name)).toEqual(["Dana Tester"]);
    expect(contactsOfCompany(db, companyId)?.people.map((p) => p.name)).toEqual(["Kai Example"]);
  });
  it("skips GitHub with a note when it answers with an error, and still searches", async () => {
    const id = db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs", website: "acme.example", websiteChecked: true }).returning({ id: companies.id }).get().id;
    const pages = { ...SITE } as Record<string, string | object>;
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = input.toString();
      if (url.startsWith("https://api.github.com")) return new Response("oops", { status: 500 });
      const body = pages[url];
      return body === undefined ? new Response("", { status: 404 }) : new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    queueRun(db, "people", { companyIds: [id] });
    await tick(db, { people: peopleHandler({ runner: fakeClaude(), fetcher, gapMs: 0 }) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done" });
    expect(contactsOfCompany(db, id)!.search.notes).toBe("Team page names the CTO. GitHub couldn't be read (GitHub answered 500).");
    expect(contactsOfCompany(db, id)!.people.some((p) => p.check === "github")).toBe(false);
  });
});
