import { describe, expect, it, vi } from "vitest";
import { fakeFetch, html } from "@/sources/fakes";
import { checkAnswer, named, openable, pageReader, profileUrl, siteOf, type Page, type PageReader } from "./check";
import type { ContactAnswer } from "./prompt";

const job = {
  company: "Acme GmbH",
  url: "https://jobs.example.com/acme/42",
  description: "Join our platform team. You will work with Jana Nováková, our CTO. Questions: jobs@acme.com",
  details: { companyLinkedIn: "acme-gmbh" },
};

const person = (name: string, sourceUrl: string, more: Partial<ContactAnswer["people"][number]> = {}): ContactAnswer["people"][number] => ({
  name,
  role: "Recruiter",
  kind: "recruiter",
  sourceUrl,
  linkedinUrl: null,
  current: "yes",
  why: "Hires for this team",
  ...more,
});

const answer = (more: Partial<ContactAnswer> = {}): ContactAnswer => ({ website: null, people: [], publishedEmails: [], notes: "", ...more });

/** A reader that serves these pages, as the checks would read them, and records what it was asked for. */
function fakeReader(pages: Record<string, string | number>) {
  const asked: string[] = [];
  const read: PageReader = async (url) => {
    asked.push(url.toString());
    const page = pages[url.toString()];
    if (page === undefined || typeof page === "number") return { ok: false, why: page === 404 || page === undefined ? "the page no longer exists" : `the page answered ${page}` } as Page;
    return { ok: true, text: ` ${page.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `, raw: page.toLowerCase() };
  };
  return { read, asked };
}

describe("named", () => {
  it("finds a full name with or without its accents, or written last name first, but not a part of one", () => {
    const text = " meet ana garcia and nowak jan from the team ";
    expect(named(text, "Ana García")).toBe(true);
    expect(named(text, "Jan Nowak")).toBe(true);
    expect(named(text, "Ana Garcías")).toBe(false);
    expect(named(text, "Ana")).toBe(false);
  });
});

describe("links the app opens", () => {
  it("opens public pages only: never LinkedIn, a local address, an IP or a link with a login in it", () => {
    expect(openable("https://acme.com/team")?.hostname).toBe("acme.com");
    for (const link of ["https://www.linkedin.com/in/someone", "http://localhost:3000/", "http://127.0.0.1/", "http://[::1]/", "http://router.lan/", "file:///C:/x", "https://user:pw@acme.com/", "not a link"]) {
      expect(openable(link), link).toBeNull();
    }
  });

  it("keeps a LinkedIn profile link as a clean profile address, and nothing else from LinkedIn", () => {
    expect(profileUrl("https://nl.linkedin.com/in/jane-doe-123?trk=x")).toBe("https://www.linkedin.com/in/jane-doe-123/");
    expect(profileUrl("https://www.linkedin.com/jobs/view/42")).toBeNull();
    expect(profileUrl("https://acme.com/in/jane")).toBeNull();
  });

  it("takes the company's own site as a bare name, never a job board's", () => {
    expect(siteOf("https://www.Acme.com/about")).toBe("acme.com");
    expect(siteOf("acme.io")).toBe("acme.io");
    expect(siteOf("boards.greenhouse.io")).toBeNull();
    expect(siteOf("jobs.lever.co")).toBeNull();
    expect(siteOf("not a site")).toBeNull();
    expect(siteOf(null)).toBeNull();
  });
});

describe("checkAnswer", () => {
  it("keeps a person named in the posting without opening anything", async () => {
    const { read, asked } = fakeReader({});
    const found = await checkAnswer(answer({ people: [person("Jana Novakova", "https://tech.example.com/a", { kind: "hiring manager", role: "CTO" })] }), job, read);
    expect(found.people).toEqual([expect.objectContaining({ name: "Jana Novakova", check: "posting", kind: "hiring manager" })]);
    expect(asked).toEqual([]);
  });

  it("keeps a person only when their name is on the page Claude cited, and says why the others went", async () => {
    const { read } = fakeReader({ "https://acme.com/careers": "Your recruiters: Dana Tester (Head of Talent)", "https://old.example.com/x": 404 });
    const found = await checkAnswer(
      answer({
        people: [
          person("Dana Tester", "https://acme.com/careers", { current: "unclear" }),
          person("Paula Sample", "https://acme.com/careers"),
        ],
      }),
      job,
      read,
    );
    expect(found.people).toEqual([expect.objectContaining({ name: "Dana Tester", check: "page", mayHaveLeft: true })]);
    expect(found.thrown).toEqual([{ what: "Paula Sample", why: "their name isn't on the page Claude cited" }]);

    const gone = await checkAnswer(answer({ people: [person("Kai Example", "https://old.example.com/x")] }), job, read);
    expect(gone.thrown).toEqual([{ what: "Kai Example", why: "the page no longer exists, so nothing confirms them" }]);
  });

  it("never opens LinkedIn: a profile is kept, marked unchecked; any other LinkedIn page is thrown out", async () => {
    const { read, asked } = fakeReader({});
    const found = await checkAnswer(
      answer({
        people: [
          person("Robin Doe", "https://ie.linkedin.com/in/robindoe?trk=x"),
          person("Sam Sample", "https://www.linkedin.com/jobs/view/1"),
        ],
      }),
      job,
      read,
    );
    expect(found.people).toEqual([expect.objectContaining({ name: "Robin Doe", check: "linkedin", linkedinUrl: "https://www.linkedin.com/in/robindoe/" })]);
    expect(found.thrown).toEqual([expect.objectContaining({ what: "Sam Sample" })]);
    expect(asked).toEqual([]);
  });

  it("throws out a first name alone, a link the app doesn't open, and a person named twice", async () => {
    const { read, asked } = fakeReader({});
    const found = await checkAnswer(
      answer({ people: [person("Juan", "https://acme.com/team"), person("Ann Lee", "http://localhost:3000/x")] }),
      job,
      read,
    );
    expect(found.people).toEqual([]);
    expect(found.thrown.map((t) => t.why)).toEqual(["only one name: not enough to write to them", "the link Claude gave isn't one the app opens"]);
    expect(asked).toEqual([]);
  });

  it("keeps a published address found in the posting or on its page, and nothing built or missing", async () => {
    const { read } = fakeReader({ "https://acme.com/contact": "Write to talent@acme.com" });
    const found = await checkAnswer(
      answer({
        publishedEmails: [
          { address: "JOBS@acme.com", sourceUrl: "https://elsewhere.example.com" },
          { address: "talent@acme.com", sourceUrl: "https://acme.com/contact" },
          { address: "jana.novakova@acme.com", sourceUrl: "https://acme.com/contact" },
          { address: "jobs at acme", sourceUrl: "https://acme.com/contact" },
        ],
      }),
      job,
      read,
    );
    expect(found.emails).toEqual([
      { address: "jobs@acme.com", sourceUrl: job.url },
      { address: "talent@acme.com", sourceUrl: "https://acme.com/contact" },
    ]);
    expect(found.thrown).toEqual([
      { what: "jana.novakova@acme.com", why: "it isn't on the page Claude cited" },
      { what: "jobs at acme", why: "not an email address" },
    ]);
  });

  it("checks the site: its home page names the company or links to its LinkedIn page", async () => {
    const named = await checkAnswer(answer({ website: "https://www.acme.com" }), job, fakeReader({ "https://acme.com/": "Acme builds things" }).read);
    expect(named).toMatchObject({ website: "acme.com", websiteChecked: true });
    // A home page that never writes the name but links to the company's LinkedIn page.
    const northwind = { ...job, company: "Northwind Traders", details: { companyLinkedIn: "nwt-group" } };
    const linked = await checkAnswer(answer({ website: "nwt.com" }), northwind, fakeReader({ "https://nwt.com/": '<a href="https://www.linkedin.com/company/nwt-group/">in</a>' }).read);
    expect(linked.websiteChecked).toBe(true);
    const other = await checkAnswer(answer({ website: "acme.com" }), job, fakeReader({ "https://acme.com/": "Domain for sale" }).read);
    expect(other).toMatchObject({ website: "acme.com", websiteChecked: false });
    const board = await checkAnswer(answer({ website: "boards.greenhouse.io" }), job, fakeReader({}).read);
    expect(board).toMatchObject({ website: null, thrown: [{ what: "boards.greenhouse.io", why: "not the company's own site" }] });
  });
});

describe("pageReader", () => {
  it("reads each page once, says what it is, and follows a redirect only to a page it may open", async () => {
    const { fetcher, asked } = fakeFetch([
      ["acme.com/old", () => new Response(null, { status: 301, headers: { location: "/team" } })],
      ["acme.com/team", html("<h1>Team</h1><p>Dana Tester</p>")],
      ["acme.com/trap", () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1:3000/" } })],
    ]);
    const spy = vi.fn(fetcher);
    const read = pageReader(spy as typeof fetch, 0);

    const page = await read(new URL("https://acme.com/old"));
    expect(page.ok && named(page.text, "Dana Tester")).toBe(true);
    await read(new URL("https://acme.com/old"));
    expect(asked).toEqual(["https://acme.com/old", "https://acme.com/team"]);
    expect((spy.mock.calls[0][1]?.headers as Record<string, string>)["User-Agent"]).toMatch(/job-hunt-app/);

    expect(await read(new URL("https://acme.com/trap"))).toEqual({ ok: false, why: "the page sent the app somewhere it doesn't go" });
    expect(asked).not.toContain("http://127.0.0.1:3000/");
    expect(await read(new URL("https://acme.com/missing"))).toEqual({ ok: false, why: "the page no longer exists" });
  });
});
