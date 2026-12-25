import { describe, expect, it } from "vitest";
import { placeCheck } from "@/checks/rules";
import { placeOf } from "@/lib/places";
import { europeLists, devSearches } from "./fakes";
import { FOCUS_FREEHIRE_PAGES, focusCountries, freehireSearches, linkedInLocations, linkedInPlaces, placesOf, type LocationList } from "./locations";
import type { Searches } from "./types";

const list = (name: string, codes: string[], over: Partial<LocationList> = {}): LocationList => ({
  id: name.toLowerCase(),
  name,
  active: true,
  remote: false,
  places: codes.map((code) => ({ kind: "country", code })),
  ...over,
});
const job = (location: string, countries: string[], workMode: "remote" | "onsite" | null = null) => ({ location, countries, workMode });

describe("location lists", () => {
  it("cover a long list: all of Europe, Qatar, the UAE, Vancouver and remote jobs", () => {
    const places = placesOf(europeLists);
    expect(placeOf(job("Milan, Italy", ["it"]), places)).toBe("in");
    expect(placeOf(job("Doha, Qatar", ["qa"]), places)).toBe("in");
    expect(placeOf(job("Vancouver, British Columbia, Canada", ["ca"]), places)).toBe("in");
    expect(placeOf(job("Toronto, Ontario, Canada", ["ca"]), places)).toBe("out");
    expect(placeOf(job("Austin, Texas, United States", ["us"]), places)).toBe("out");
    expect(placeOf(job("Remote", [], "remote"), places)).toBe("in");
    expect(placeOf(job("United States (Remote)", ["us"], "remote"), places)).toBe("remote-elsewhere");
  });

  it("give LinkedIn one search per place, LinkedIn's places of before first, then Remote", () => {
    const names = linkedInLocations(europeLists);
    expect(names.slice(0, 10)).toEqual(["Netherlands", "Germany", "Ireland", "Belgium", "Luxembourg", "United Kingdom", "Qatar", "United Arab Emirates", "Vancouver, Canada", "Spain"]);
    expect(names).toHaveLength(36);
    expect(names.at(-1)).toBe("Remote");
  });

  it("search and keep only the places of the lists that are on", () => {
    const lists = [list("Gulf", ["qa", "ae"]), list("Benelux", ["nl", "be", "lu"], { active: false })];
    const places = placesOf(lists);
    expect(placeOf(job("Dubai, United Arab Emirates", ["ae"]), places)).toBe("in");
    expect(placeOf(job("Amsterdam, Netherlands", ["nl"]), places)).toBe("out");
    // No list counts remote jobs: one in Germany is out, one with no country is left to the other checks.
    expect(placeOf(job("Germany (Remote)", ["de"], "remote"), places)).toBe("out");
    expect(placeOf(job("Remote", [], "remote"), places)).toBe("unknown");
    expect(placeCheck({ title: "Backend", location: "Berlin, Germany", countries: ["de"], workMode: null, seniority: null, description: null, details: {} }, places)).toMatchObject({ effect: "drop", label: "Outside your places" });

    expect(linkedInLocations(lists)).toEqual(["Qatar", "United Arab Emirates"]);
    const freehire = freehireSearches(devSearches.freehire, lists);
    // The remote searches wait for a list that counts remote jobs; the others search the lists' countries.
    expect(freehire.map((s) => s.name)).toEqual(devSearches.freehire.filter((s) => !s.name.startsWith("remote")).map((s) => s.name));
    expect(freehire[0].params).toEqual({ category: "backend", seniority: "junior", countries: ["QA", "AE"] });
  });

  it("search the focus countries on their own, deeper, and the other places together", () => {
    expect(focusCountries(europeLists)).toEqual(["nl", "de", "es"]);
    const lists = [
      list("Mine", [], {
        places: [
          { kind: "country", code: "nl", focus: true },
          { kind: "country", code: "pt" },
          { kind: "country", code: "es", focus: true },
          { kind: "city", name: "Vancouver", country: "ca" },
          { kind: "city", name: "Barcelona", country: "es" },
        ],
      }),
      list("Off", ["de"], { active: false, places: [{ kind: "country", code: "de", focus: true }] }),
    ];
    // Barcelona is in Spain, which its own searches cover whole, here and on freehire.
    expect(linkedInPlaces(lists)).toEqual({ focus: ["Netherlands", "Spain"], others: ["Portugal", "Vancouver, Canada"] });

    const searches: Searches["freehire"] = [
      { name: "backend, junior", params: { category: "backend", seniority: "junior" } },
      { name: "junior titles", params: { q: "title:junior" } },
    ];
    expect(freehireSearches(searches, lists, { unstated: true })).toEqual([
      { name: "backend, junior · Netherlands", params: { category: "backend", seniority: "junior", seniority_include_unspecified: "true", countries: ["NL"] }, pages: FOCUS_FREEHIRE_PAGES },
      { name: "backend, junior · Spain", params: { category: "backend", seniority: "junior", seniority_include_unspecified: "true", countries: ["ES"] }, pages: FOCUS_FREEHIRE_PAGES },
      { name: "backend, junior", params: { category: "backend", seniority: "junior", countries: ["PT"], cities: ["Vancouver"] }, pages: 1 },
      // A search by title states no level to widen.
      { name: "junior titles · Netherlands", params: { q: "title:junior", countries: ["NL"] }, pages: FOCUS_FREEHIRE_PAGES },
      { name: "junior titles · Spain", params: { q: "title:junior", countries: ["ES"] }, pages: FOCUS_FREEHIRE_PAGES },
      { name: "junior titles", params: { q: "title:junior", countries: ["PT"], cities: ["Vancouver"] }, pages: 1 },
    ]);
    // Without the switch, only what freehire labels junior; and no search for "the others" when every place is a focus.
    const onlyFocus = [list("Focus", [], { places: [{ kind: "country", code: "de", focus: true }] })];
    expect(freehireSearches(searches.slice(0, 1), onlyFocus)).toEqual([
      { name: "backend, junior · Germany", params: { category: "backend", seniority: "junior", countries: ["DE"] }, pages: FOCUS_FREEHIRE_PAGES },
    ]);
  });

  it("count a city without its whole country, and put the lists that are on together", () => {
    const lists = [list("Canada west", [], { places: [{ kind: "city", name: "Vancouver", country: "ca" }] }), list("Nordics", ["se", "no"], { remote: true })];
    const places = { ...placesOf(lists), home: "ma" };
    expect(placeOf(job("Vancouver, BC, Canada", ["ca"]), places)).toBe("in");
    expect(placeOf(job("Montreal, Quebec, Canada", ["ca"]), places)).toBe("out");
    expect(placeOf(job("Oslo, Norway", ["no"]), places)).toBe("in");
    expect(placeOf(job("Remote, Morocco", ["ma"], "remote"), places)).toBe("in");
    expect(linkedInLocations(lists)).toEqual(["Vancouver, Canada", "Sweden", "Norway", "Remote"]);
    expect(freehireSearches(devSearches.freehire, lists)[0].params).toMatchObject({ countries: ["SE", "NO"], cities: ["Vancouver"] });
    // Old saved searches with places of their own get the lists' places instead.
    const old = [{ name: "old", params: { category: "backend", regions: ["eu", "uk"], countries: ["CH"], cities: ["Vancouver"] } }];
    expect(freehireSearches(old, [list("Gulf", ["qa"])])[0].params).toEqual({ category: "backend", countries: ["QA"] });
  });
});
