/** Finding a place while you type, for one box that takes countries and cities. */
import { COUNTRIES, countryCode, countryName, EUROPE, KNOWN_CITIES } from "@/lib/places";
import { normalize } from "@/lib/text";
import type { ListPlace } from "./locations";

export interface PlaceOption {
  id: string;
  label: string;
  detail: string;
  places: ListPlace[];
}

export const placeLabel = (p: ListPlace) => (p.kind === "country" ? countryName(p.code) : p.name);
export const placeKey = (p: ListPlace) => (p.kind === "country" ? p.code : `${p.country}:${normalize(p.name)}`);

const country = (code: string): PlaceOption => ({ id: code, label: countryName(code), detail: "The whole country", places: [{ kind: "country", code }] });
const city = (name: string, code: string): PlaceOption => ({ id: `${code}:${normalize(name)}`, label: `${name}, ${countryName(code)}`, detail: "This city only", places: [{ kind: "city", name, country: code }] });

/** What to offer for what's typed, without what you already have. "Ghent, Belgium" offers that city, known or not. */
export function placeOptions(typed: string, have: ListPlace[]): PlaceOption[] {
  const taken = new Set(have.map(placeKey));
  const q = normalize(typed);
  const starts = (name: string) => normalize(name).startsWith(q) || normalize(name).split(" ").some((w) => w.startsWith(q));
  const options: PlaceOption[] = [];
  const [first, ...rest] = typed.split(",");
  const named = rest.length ? countryCode(rest.join(",").trim()) : undefined;
  if (named && first.trim().length >= 2) options.push(city(first.trim().replace(/\s+/g, " "), named));
  options.push(...COUNTRIES.filter((c) => !q || starts(c.name) || countryCode(typed) === c.code).map((c) => country(c.code)));
  const europe = EUROPE.filter((c) => !taken.has(c));
  if (europe.length > 1 && (!q || "europe".startsWith(q) || "all of europe".startsWith(q))) options.unshift({ id: "europe", label: "All of Europe", detail: `${europe.length} countries`, places: europe.map((code) => ({ kind: "country", code })) });
  if (q) options.push(...KNOWN_CITIES.filter((c) => starts(c.name)).map((c) => city(c.name, c.country)));
  return options.filter((o, i) => !taken.has(o.id) && options.findIndex((x) => x.id === o.id) === i);
}
