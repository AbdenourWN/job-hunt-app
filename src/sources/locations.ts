/**
 * Your location lists (Settings → Search): named lists of places, each switched on or off for collects. A
 * collect searches the places of every list that is on, on LinkedIn (one search per place, a few per collect in
 * turn) and on freehire (its searches, with the lists' countries and cities), and the place check keeps only the
 * jobs in those places. Lists that are off wait, unchanged, until you switch them on.
 *
 * A country can be a focus (★): every collect searches it on its own and deeper, on freehire (all its pages)
 * and on LinkedIn (several pages), instead of waiting for its turn.
 */
import { countryName, type Places } from "@/lib/places";
import { normalize } from "@/lib/text";
import type { Searches } from "./types";

export type ListPlace = { kind: "country"; code: string; focus?: boolean } | { kind: "city"; name: string; country: string };

export interface LocationList {
  id: string;
  name: string;
  /** Used by collects. */
  active: boolean;
  places: ListPlace[];
  /** Remote jobs count too (when they can be done from where you live or from your places). */
  remote: boolean;
}

/** Your first list, empty: setup asks where to look. */
export const DEFAULT_LOCATION_LISTS: LocationList[] = [{ id: "my-places", name: "My places", active: true, places: [], remote: false }];

export const activeLists = (lists: LocationList[]) => lists.filter((l) => l.active);

/** The places of the lists that are on, together: what the place check keeps. */
export function placesOf(lists: LocationList[]): Places {
  const places: Places = { countries: new Set(), cities: new Map(), remote: false };
  for (const list of activeLists(lists)) {
    places.remote ||= list.remote;
    for (const p of list.places) {
      if (p.kind === "country") places.countries.add(p.code);
      else places.cities.set(p.country, [...new Set([...(places.cities.get(p.country) ?? []), normalize(p.name)])]);
    }
  }
  return places;
}

/** The focus countries (★) of the lists that are on, in their order: ["nl", "es", "de"]. */
export function focusCountries(lists: LocationList[]): string[] {
  return [...new Set(activeLists(lists).flatMap((l) => l.places.flatMap((p) => (p.kind === "country" && p.focus ? [p.code] : []))))];
}

/** Every country of the lists that are on, the focus ones first; a city counts as its country. Where company searches look. */
export const listCountries = (lists: LocationList[]): string[] => [
  ...new Set([...focusCountries(lists), ...activeLists(lists).flatMap((l) => l.places.map((p) => (p.kind === "country" ? p.code : p.country)))]),
];

const linkedInName = (p: ListPlace) => (p.kind === "country" ? countryName(p.code) : `${p.name}, ${countryName(p.country)}`);

/** LinkedIn's searches: one per place of the lists that are on ("Netherlands", "Vancouver, Canada"), then "Remote". */
export function linkedInLocations(lists: LocationList[]): string[] {
  const names = activeLists(lists).flatMap((l) => l.places.map(linkedInName));
  if (activeLists(lists).some((l) => l.remote)) names.push("Remote");
  return [...new Set(names)];
}

/**
 * LinkedIn's places split: the focus countries, searched every collect, and the others, which take turns. A
 * city in a focus country has no search of its own: its country's covers it.
 */
export function linkedInPlaces(lists: LocationList[]): { focus: string[]; others: string[] } {
  const codes = focusCountries(lists);
  const covered = new Set(activeLists(lists).flatMap((l) => l.places.filter((p) => codes.includes(p.kind === "country" ? p.code : p.country)).map(linkedInName)));
  return { focus: codes.map(countryName), others: linkedInLocations(lists).filter((name) => !covered.has(name)) };
}

const PLACE_PARAMS = ["regions", "countries", "cities"];
const isRemote = (search: Searches["freehire"][number]) => [search.params.work_mode ?? []].flat().includes("remote");

/** One freehire search of a collect, and how many pages of results it reads at most. */
export interface FreehireSearch {
  name: string;
  params: Record<string, string | string[]>;
  pages: number;
}

/** freehire pages a focus country's search reads at most: 100 jobs each. */
export const FOCUS_FREEHIRE_PAGES = 5;

/**
 * freehire's searches for this collect. Each search for jobs in places runs once per focus country on its own,
 * reading all its pages (and, with `unstated`, jobs that state no level too), then once for the other places
 * with the lists' countries and cities instead of its own. The remote searches run only when a list counts
 * remote jobs.
 */
export function freehireSearches(searches: Searches["freehire"], lists: LocationList[], { unstated = false } = {}): FreehireSearch[] {
  const places = placesOf(lists);
  const focus = focusCountries(lists);
  const countries = [...places.countries].filter((c) => !focus.includes(c)).map((c) => c.toUpperCase());
  const cities = activeLists(lists).flatMap((l) => l.places.flatMap((p) => (p.kind === "city" && !focus.includes(p.country) ? [p.name] : [])));
  return searches.flatMap((search): FreehireSearch[] => {
    if (isRemote(search)) return places.remote ? [{ ...search, pages: 1 }] : [];
    const params = Object.fromEntries(Object.entries(search.params).filter(([k]) => !PLACE_PARAMS.includes(k)));
    const level: Record<string, string> = unstated && params.seniority ? { seniority_include_unspecified: "true" } : {};
    const own = focus.map((code) => ({ name: `${search.name} · ${countryName(code)}`, params: { ...params, ...level, countries: [code.toUpperCase()] }, pages: FOCUS_FREEHIRE_PAGES }));
    if (!countries.length && !cities.length) return own;
    return [...own, { ...search, params: { ...params, ...(countries.length ? { countries } : {}), ...(cities.length ? { cities: [...new Set(cities)] } : {}) }, pages: 1 }];
  });
}
