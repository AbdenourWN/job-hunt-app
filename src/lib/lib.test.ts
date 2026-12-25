import { describe, expect, it } from "vitest";
import { clampPage, pageNumbers, slicePage, type AskedPage } from "./pages";
import { testPlaces } from "@/candidate/fakes";
import { countriesIn, placeOf as placeIn } from "./places";
import { cleanUrl, htmlToText, jobKey } from "./text";

const placeOf = (job: Parameters<typeof placeIn>[0]) => placeIn(job, testPlaces);

describe("text", () => {
  it("gives the same key to the same job written two ways", () => {
    expect(jobKey("Acme GmbH", "Backend Engineer (m/f/d)", "de")).toBe(jobKey("ACME", "Backend Engineer", "de"));
    expect(jobKey("Société Générale", "Développeur Backend - Remote", "fr")).toBe(jobKey("Societe Generale S.A.", "Developpeur backend", "fr"));
    expect(jobKey("Acme", "Backend Engineer", "de")).not.toBe(jobKey("Acme", "Backend Engineer", "nl"));
  });

  it("turns HTML into plain lines", () => {
    expect(htmlToText("<p>About <b>us</b></p><ul><li>Python</li><li>SQL</li></ul><p>Apply&nbsp;now<br>today</p>")).toBe("About us\n\n- Python\n- SQL\n\nApply now\ntoday");
  });

  it("drops tracking from links", () => {
    expect(cleanUrl("https://pt.whatjobs.com/x?utm_source=freehire.me&utm_medium=api&id=7#top")).toBe("https://pt.whatjobs.com/x?id=7");
    expect(cleanUrl("https://nl.linkedin.com/jobs/view/123?position=1&pageNum=0&refId=a&trackingId=b")).toBe("https://nl.linkedin.com/jobs/view/123");
  });
});

describe("places", () => {
  it("find countries in locations", () => {
    expect(countriesIn("Amsterdam, North Holland, Netherlands")).toEqual(["nl"]);
    expect(countriesIn("Greater Paris Metropolitan Region")).toEqual(["fr"]);
    expect(countriesIn("Dubai, United Arab Emirates")).toEqual(["ae"]);
    expect(countriesIn("Remote")).toEqual([]);
  });

  it("know your places", () => {
    expect(placeOf({ location: "Lisbon", countries: ["pt"], workMode: "hybrid" })).toBe("in");
    expect(placeOf({ location: "Vancouver", countries: ["ca"], workMode: "onsite" })).toBe("in");
    expect(placeOf({ location: "Montreal, Quebec, Canada", countries: ["ca"], workMode: "onsite" })).toBe("out");
    expect(placeOf({ location: "Rabat, Morocco", countries: ["ma"], workMode: "remote" })).toBe("in");
    expect(placeOf({ location: "Mossel Bay, South Africa", countries: ["za"], workMode: "remote" })).toBe("remote-elsewhere");
    expect(placeOf({ location: null, countries: [], workMode: null })).toBe("unknown");
  });
});

describe("pages of a list", () => {
  const ask = (page: number, per = 25): AskedPage => ({ list: "test", pageParam: "page", perParam: "per", page, per });

  it("shows 25 rows a page, and holds a page past the end to the last one", () => {
    const rows = Array.from({ length: 57 }, (_, i) => i + 1);
    expect(slicePage(rows, ask(1)).rows).toEqual(rows.slice(0, 25));
    expect(slicePage(rows, ask(3))).toMatchObject({ rows: [51, 52, 53, 54, 55, 56, 57], info: { page: 3, total: 57 } });
    expect(slicePage(rows, ask(9)).info.page).toBe(3);
    expect(slicePage(rows, ask(0)).info.page).toBe(1);
    expect(clampPage(0, ask(4)).page).toBe(1);
  });

  it("offers the first and last pages and the ones around this one, never a gap of one page", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(1, 12)).toEqual([1, 2, "…", 12]);
    expect(pageNumbers(4, 12)).toEqual([1, 2, 3, 4, 5, "…", 12]);
    expect(pageNumbers(6, 12)).toEqual([1, "…", 5, 6, 7, "…", 12]);
    expect(pageNumbers(9, 12)).toEqual([1, "…", 8, 9, 10, 11, 12]);
    expect(pageNumbers(12, 12)).toEqual([1, "…", 11, 12]);
  });
});
