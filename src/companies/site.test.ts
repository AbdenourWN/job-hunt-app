import { describe, expect, it } from "vitest";
import { Pacer } from "@/lib/pacer";
import { isDevRole } from "@/candidate/words";
import { testCandidate } from "@/candidate/fakes";
import { boardIn, checkHome, showsField, JUNIOR_TITLE, namesCompany, readSite, sectionLinks, siteName, sitesFromJobs, visaWords } from "./site";

const HOME = `<html><body><h1>Acme builds payment software</h1>
<nav><a href="/about-us">About us</a><a href="https://careers.acme.example/">Careers</a><a href="https://www.linkedin.com/company/acme">LinkedIn</a></nav></body></html>`;
const ABOUT = `<p>Acme is a fintech company of 120 people in Amsterdam. We offer visa sponsorship and relocation support for international hires.</p>`;
const CAREERS = `<p>Join us!</p><iframe src="https://boards.greenhouse.io/embed/job_board?for=acmepay"></iframe>`;
const BOARD = { jobs: [
  { title: "Junior Backend Engineer", absolute_url: "https://boards.greenhouse.io/acmepay/jobs/1", location: { name: "Amsterdam" } },
  { title: "Account Executive", absolute_url: "https://boards.greenhouse.io/acmepay/jobs/2", location: { name: "London" } },
  { title: "Senior Frontend Developer", absolute_url: "javascript:alert(1)", location: { name: "Amsterdam" } },
] };

/** A fake web: these addresses answer, everything else is a 404. */
function web(pages: Record<string, string | object>) {
  const asked: string[] = [];
  const fetcher = (async (input: URL | string) => {
    const url = input.toString();
    asked.push(url);
    const body = pages[url];
    if (body === undefined) return new Response("", { status: 404 });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { fetcher, asked };
}

describe("a company's site", () => {
  it("names a host's own site", () => {
    expect(siteName("careers.acme.co.uk")).toBe("acme.co.uk");
    expect(siteName("www.jobs.acme.com")).toBe("acme.com");
  });

  it("takes a site from the company's job links only when it is named like the company", () => {
    expect(sitesFromJobs("Acme Pay", ["https://careers.acmepay.com/jobs/1", "https://boards.greenhouse.io/acmepay/jobs/1", "https://www.freehire.dev/job/2", "https://globex.com/jobs"])).toEqual(["acmepay.com"]);
    expect(sitesFromJobs("Acme", ["https://www.linkedin.com/jobs/view/1"])).toEqual([]);
  });

  it("checks a home page names the company", () => {
    expect(namesCompany("Acme B.V.", "acme.example", HOME)).toBe(true);
    expect(namesCompany("Globex", "other.example", HOME)).toBe(false);
  });

  it("finds the About and Careers links, the careers one possibly on a job board", () => {
    const links = sectionLinks(HOME, new URL("https://acme.example/"));
    expect(links.about?.toString()).toBe("https://acme.example/about-us");
    expect(links.careers?.toString()).toBe("https://careers.acme.example/");
  });

  it("finds them in other languages of Europe, by their words or address", () => {
    const at = (html: string) => {
      const l = sectionLinks(html, new URL("https://acme.example/"));
      return [l.about?.pathname, l.careers?.pathname];
    };
    expect(at(`<a href="/x">Über uns</a><a href="/y">Karriere</a>`)).toEqual(["/x", "/y"]);
    expect(at(`<a href="/x">À propos</a><a href="/y">Nous rejoindre</a>`)).toEqual(["/x", "/y"]);
    expect(at(`<a href="/x">Quiénes somos</a><a href="/y">Trabaja con nosotros</a>`)).toEqual(["/x", "/y"]);
    expect(at(`<a href="/om-oss">Mer</a><a href="/lediga-jobb">Mer</a>`)).toEqual(["/om-oss", "/lediga-jobb"]);
    expect(at(`<a href="/x">Produkte</a><a href="/y">Kontakt</a>`)).toEqual([undefined, undefined]);
  });

  it("keeps a company the AI named only when its own page names it", async () => {
    const { fetcher } = web({
      "https://acme.example/": HOME,
      "https://parked.example/": "<p>Parked.example: buy this domain</p>",
      "https://globex.example/": "<p>Coming soon</p>",
      "https://hp.example/": "<title>HP</title>",
    });
    const check = (name: string, site: string) => checkHome(name, site, fetcher, new Pacer(0, 0));
    expect(await check("Acme B.V.", "acme.example")).toBe(true);
    expect(await check("HP", "hp.example")).toBe(true);
    expect(await check("Parked", "parked.example")).toBe(false);
    // The address alone proves nothing: the AI gave it.
    expect(await check("Globex", "globex.example")).toBe(false);
    expect(await check("Nowhere", "nowhere.example")).toBe(false);
  });

  it("tells whether a site shows a sign of your field", () => {
    const site = (text: string, roleCount: number | null = null) => ({ website: "a.example", pages: [{ kind: "home" as const, url: "", text }], board: null, roleCount, roles: [], visa: null, notes: [] });
    expect(showsField(site("We bake bread. Visit our web shop"), testCandidate)).toBe(false);
    expect(showsField(site("Wir suchen Entwicklerinnen"), testCandidate)).toBe(true);
    expect(showsField(site("We bake bread", 2), testCandidate)).toBe(true);
    // Another field's words may be in a language the app can't match: any page will do.
    const nurse = { ...testCandidate, field: "hospital nursing", titles: ["Staff Nurse"] };
    expect(showsField(site("Pflegefachkraft gesucht"), nurse)).toBe(true);
    expect(showsField(site(" "), nurse)).toBe(false);
  });

  it("knows the job boards it can read", () => {
    expect(boardIn("https://boards.greenhouse.io/embed/job_board?for=acmepay")).toEqual({ kind: "greenhouse", slug: "acmepay" });
    expect(boardIn("https://job-boards.eu.greenhouse.io/acme/jobs/1")).toEqual({ kind: "greenhouse", slug: "acme", eu: true });
    expect(boardIn("https://jobs.eu.lever.co/acme/123")).toEqual({ kind: "lever", slug: "acme", eu: true });
    expect(boardIn("https://jobs.ashbyhq.com/acme")).toEqual({ kind: "ashby", slug: "acme" });
    expect(boardIn("https://acme.recruitee.com/o/dev")).toEqual({ kind: "recruitee", slug: "acme" });
    expect(boardIn("https://acme.jobs.personio.de/job/1")).toEqual({ kind: "personio", slug: "acme" });
    expect(boardIn("https://apply.workable.com/acme/j/123")).toEqual({ kind: "workable", slug: "acme" });
    expect(boardIn("https://acme.example/careers")).toBeNull();
  });

  it("tells developer roles and junior ones by their title", () => {
    expect(isDevRole("Junior Backend Engineer")).toBe(true);
    expect(isDevRole("Full-Stack Developer (m/f/d)")).toBe(true);
    expect(isDevRole("Account Executive")).toBe(false);
    expect(isDevRole("Technical Recruiter")).toBe(false);
    expect(JUNIOR_TITLE.test("Graduate Software Engineer")).toBe(true);
  });

  it("finds visa and moving help in other languages", () => {
    expect(visaWords("<p>Wir bieten Unterstützung beim Umzug und mehr.</p>")).toBe("Wir bieten Unterstützung beim Umzug und mehr.");
    expect(visaWords("<p>Nous offrons une aide à la relocalisation.</p>")).toBe("Nous offrons une aide à la relocalisation.");
    expect(visaWords("<p>Zahlen Sie mit Visa.</p>")).toBeNull();
  });

  it("finds the sentence that says it sponsors visas", () => {
    expect(visaWords(ABOUT)).toBe("We offer visa sponsorship and relocation support for international hires.");
    expect(visaWords("<p>We are hiring in Amsterdam.</p>")).toBeNull();
  });

  it("reads the home, About and Careers pages and the board they link, and keeps only web links", async () => {
    const { fetcher, asked } = web({
      "https://acme.example/": HOME,
      "https://acme.example/about-us": ABOUT,
      "https://careers.acme.example/": CAREERS,
      "https://boards-api.greenhouse.io/v1/boards/acmepay/jobs": BOARD,
    });
    const reading = await readSite("Acme", ["wrong.example", "acme.example"], { fetcher, pacer: new Pacer(0, 0) });
    expect(reading.website).toBe("acme.example");
    expect(reading.pages.map((p) => p.kind)).toEqual(["home", "about", "careers"]);
    expect(reading.board).toEqual({ kind: "greenhouse", slug: "acmepay" });
    expect(reading.roleCount).toBe(1);
    expect(reading.roles).toEqual([{ title: "Junior Backend Engineer", url: "https://boards.greenhouse.io/acmepay/jobs/1", location: "Amsterdam" }]);
    expect(reading.visa).toEqual({ quote: "We offer visa sponsorship and relocation support for international hires.", url: "https://acme.example/about-us" });
    expect(reading.notes).toEqual(["wrong.example: the page no longer exists"]);
    expect(asked.some((u) => u.includes("linkedin"))).toBe(false);
  });

  it("says what it couldn't do when no site names the company", async () => {
    const { fetcher } = web({ "https://globex.example/": "<p>Globex</p>" });
    const reading = await readSite("Acme", ["globex.example"], { fetcher, pacer: new Pacer(0, 0) });
    expect(reading).toMatchObject({ website: null, pages: [], notes: ["globex.example doesn't name Acme", "No site that names the company"] });
  });

  it("trusts a site you gave, even when the page doesn't name the company", async () => {
    const { fetcher } = web({ "https://globex.example/": "<p>Welcome</p>" });
    const reading = await readSite("Acme", ["globex.example"], { fetcher, trusted: true, pacer: new Pacer(0, 0) });
    expect(reading.website).toBe("globex.example");
  });
});
