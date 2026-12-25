import { describe, expect, it } from "vitest";
import { siteName, skippedSite } from "@/lib/sites";
import { fakeFetch, freehireJob, html, json, linkedInCard, linkedInPosting } from "./fakes";
import { searchFreehire } from "./freehire";
import { fetchLinkedInPosting, LinkedInBlocked, parseSearch, searchLinkedIn } from "./linkedin";

describe("freehire", () => {
  it("asks for fresh jobs with their text, and maps what comes back", async () => {
    const { fetcher, asked } = fakeFetch([["freehire.me", json({ data: [freehireJob(), freehireJob({ public_slug: "gone", closed_at: "2026-10-31" })] })]]);
    const jobs = await searchFreehire({ name: "backend", params: { category: "backend", regions: ["eu", "uk"] } }, 14, fetcher);

    const url = new URL(asked[0]);
    expect(url.searchParams.get("description_format")).toBe("text");
    expect(url.searchParams.get("posted_within_days")).toBe("14");
    expect(url.searchParams.get("reality")).toBe("fresh");
    expect(url.searchParams.getAll("regions")).toEqual(["eu", "uk"]);

    expect(jobs).toEqual([
      {
        source: "freehire",
        sourceId: "junior-backend-acme-x1",
        url: "https://boards.example.com/acme/123",
        title: "Junior Backend Engineer",
        company: "Acme",
        location: "Lisbon, Portugal",
        countries: ["pt"],
        cities: ["Lisbon"],
        workMode: "hybrid",
        seniority: "junior",
        postedAt: "2026-10-30T10:00:00Z",
        description: "We build APIs with Python.\nYou know FastAPI.",
        details: {
          summary: "Junior backend role building APIs.",
          requirements: [{ text: "Python", priority: "required" }],
          postingLanguage: "en",
          category: "backend",
          salary: "30,000–40,000 EUR a year",
        },
      },
    ]);
  });

  it("leaves out the sites you skip and the languages the check drops, and reads page after page to the last", async () => {
    const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => freehireJob({ public_slug: `j${from + i}` }));
    const { fetcher, asked } = fakeFetch([
      ["offset=0", json({ data: page(100, 0), meta: { total: 230 } })],
      ["offset=100", json({ data: page(100, 100), meta: { total: 230 } })],
      ["offset=200", json({ data: page(30, 200), meta: { total: 230 } })],
    ]);
    const jobs = await searchFreehire({ name: "backend · Netherlands", params: { countries: ["NL"] } }, 14, fetcher, { pages: 5, skip: ["whatjobs"], notIn: ["nl", "de", "es"] });
    expect(jobs).toHaveLength(230);
    expect(asked).toHaveLength(3);
    const url = new URL(asked[0]);
    expect(url.searchParams.get("limit")).toBe("100");
    expect(url.searchParams.getAll("source_exclude")).toEqual(["whatjobs"]);
    expect(url.searchParams.getAll("posting_language_exclude")).toEqual(["nl", "de", "es"]);

    // One page by default, and no next page when freehire says there is none.
    const one = fakeFetch([["freehire.me", json({ data: page(100, 0), meta: { total: 100 } })]]);
    await searchFreehire({ name: "x", params: {} }, 14, one.fetcher, { pages: 5 });
    expect(one.asked).toHaveLength(1);
  });

  it("fails clearly when freehire is down", async () => {
    const { fetcher } = fakeFetch([["freehire.me", () => new Response("", { status: 503, statusText: "Service Unavailable" })]]);
    await expect(searchFreehire({ name: "x", params: {} }, 14, fetcher)).rejects.toThrow("freehire answered 503");
  });
});

describe("sites to skip", () => {
  it("are named by their own part of the address, whatever you type", () => {
    expect(["whatjobs", "WhatJobs", "whatjobs.com", "https://uk.whatjobs.com/jobs?q=x", "www.adzuna.co.uk"].map(siteName)).toEqual(["whatjobs", "whatjobs", "whatjobs", "whatjobs", "adzuna"]);
    expect(siteName("  ")).toBeNull();
    expect(siteName("not a site!")).toBeNull();
  });

  it("match a job's link on any of the site's addresses, and nothing else", () => {
    expect(skippedSite("https://en-za.whatjobs.com/pub_api__cpl__1", ["jobleads", "whatjobs"])).toBe("whatjobs");
    expect(skippedSite("https://boards.greenhouse.io/whatjobsltd/1", ["whatjobs"])).toBeNull();
    // A freehire redirect doesn't show the site: the name freehire gives does.
    expect(skippedSite("https://freehire.me/api/v1/go/x?src=api", ["whatjobs"], "whatjobs-nl")).toBe("whatjobs");
    expect(skippedSite("https://freehire.me/api/v1/go/x?src=api", ["whatjobs"], "jobgether")).toBeNull();
    expect(skippedSite("not a link", ["whatjobs"])).toBeNull();
  });
});

describe("LinkedIn", () => {
  it("reads the job cards, with the searched country when a card names none", () => {
    const page = linkedInCard("111", "Software Engineer I", "Diligent", "Amsterdam, North Holland, Netherlands") + linkedInCard("222", "Backend Developer", "Acme", "Randstad");
    expect(parseSearch(page, "Netherlands")).toMatchObject([
      { source: "linkedin", sourceId: "111", url: "https://www.linkedin.com/jobs/view/111", title: "Software Engineer I", company: "Diligent", countries: ["nl"], postedAt: "2026-10-28", description: null },
      { sourceId: "222", location: "Randstad", countries: ["nl"] },
    ]);
    expect(parseSearch(linkedInCard("3", "Dev", "X", "European Union"), "Remote")[0].workMode).toBe("remote");
    // The company's LinkedIn page name, from the link on its name: it tells two firms with one name apart.
    expect(parseSearch(linkedInCard("4", "Dev", "X", "Germany"), "Germany")[0].details).toEqual({ companyLinkedIn: "x" });
  });

  it("asks for the newest jobs in the time window", async () => {
    const { fetcher, asked } = fakeFetch([["seeMoreJobPostings", html(linkedInCard("1", "Dev", "X", "Germany"))]]);
    await searchLinkedIn("junior backend", "Germany", 14, fetcher);
    const url = new URL(asked[0]);
    expect(url.searchParams.get("f_TPR")).toBe("r1209600");
    expect(url.searchParams.get("sortBy")).toBe("DD");
    expect(url.searchParams.get("start")).toBe("0");
    // The third page starts at its 21st job.
    await searchLinkedIn("junior backend", "Germany", 14, fetcher, [0], 2);
    expect(new URL(asked[1]).searchParams.get("start")).toBe("20");
  });

  it("reads a posting page: its title, company and place, its text, whether it's closed, and LinkedIn's labels", async () => {
    const { fetcher } = fakeFetch([
      ["jobPosting/1", html(linkedInPosting("<p>We need <b>Python</b>.</p><ul><li>FastAPI</li></ul>"))],
      ["jobPosting/2", html(linkedInPosting("<p>Old job.</p>", { closed: true, seniority: "Internship" }))],
    ]);
    expect(await fetchLinkedInPosting("1", fetcher)).toEqual({
      title: "Software Engineer",
      company: "Acme",
      location: "Berlin, Germany",
      description: "We need Python.\n\n- FastAPI",
      closed: false,
      seniority: "Entry level",
      employmentType: "Full-time",
      companyLinkedIn: "acme-corp",
    });
    expect(await fetchLinkedInPosting("2", fetcher)).toMatchObject({ closed: true, seniority: "Internship" });
    expect(await fetchLinkedInPosting("3", fetcher)).toBeNull();
  });

  it("waits out a 429 and tries again, but stops when it lasts", async () => {
    let calls = 0;
    const flaky = fakeFetch([["jobPosting", () => (++calls < 3 ? html("", 429)() : html(linkedInPosting("<p>Hi</p>"))())]]);
    expect(await fetchLinkedInPosting("1", flaky.fetcher, [0, 0, 0])).toMatchObject({ description: "Hi" });
    expect(flaky.asked).toHaveLength(3);

    const always = fakeFetch([["jobPosting", html("", 429)]]);
    await expect(fetchLinkedInPosting("1", always.fetcher, [0, 0, 0])).rejects.toThrow("LinkedIn asked the app to stop (status 429, still after 3 retries)");
    expect(always.asked).toHaveLength(4);
  });

  it("stops at once at a bot check or a refusal, without retrying", async () => {
    for (const status of [999, 403]) {
      const blocked = fakeFetch([["jobPosting", html("", status)]]);
      await expect(fetchLinkedInPosting("1", blocked.fetcher, [0, 0, 0])).rejects.toThrow(LinkedInBlocked);
      expect(blocked.asked).toHaveLength(1);
    }
  });
});
