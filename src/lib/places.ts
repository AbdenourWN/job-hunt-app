/**
 * Countries in job locations, and whether a job is in your places. Your places come from your location lists
 * (Settings → Search).
 */
import { normalize } from "./text";

/** Two-letter country codes (lowercase) and the names locations use for them. */
const NAMES: Record<string, string[]> = {
  at: ["austria", "osterreich"], be: ["belgium", "belgique", "belgie"], bg: ["bulgaria"], hr: ["croatia"], cy: ["cyprus"],
  cz: ["czechia", "czech republic"], dk: ["denmark", "danmark"], ee: ["estonia"], fi: ["finland", "suomi"], fr: ["france"],
  de: ["germany", "deutschland"], gr: ["greece"], hu: ["hungary"], ie: ["ireland"], it: ["italy", "italia"], lv: ["latvia"],
  lt: ["lithuania"], lu: ["luxembourg"], mt: ["malta"], nl: ["netherlands", "the netherlands", "nederland"], pl: ["poland", "polska"],
  pt: ["portugal"], ro: ["romania"], sk: ["slovakia"], si: ["slovenia"], es: ["spain", "espana"], se: ["sweden", "sverige"],
  gb: ["united kingdom", "uk", "england", "scotland", "wales", "northern ireland", "great britain"],
  ch: ["switzerland", "schweiz", "suisse", "svizzera"], no: ["norway", "norge"], is: ["iceland"], li: ["liechtenstein"],
  qa: ["qatar"], ae: ["united arab emirates", "uae"], ca: ["canada"],
  us: ["united states", "united states of america", "usa"], in: ["india"], au: ["australia"], nz: ["new zealand"],
  sg: ["singapore"], br: ["brazil", "brasil"], mx: ["mexico"], ar: ["argentina"], co: ["colombia"], cl: ["chile"],
  jp: ["japan"], cn: ["china"], hk: ["hong kong"], tw: ["taiwan"], kr: ["south korea", "korea"], ph: ["philippines"],
  my: ["malaysia"], id: ["indonesia"], th: ["thailand"], vn: ["vietnam", "viet nam"], pk: ["pakistan"], bd: ["bangladesh"],
  lk: ["sri lanka"], eg: ["egypt"], ma: ["morocco"], tn: ["tunisia"], dz: ["algeria"], za: ["south africa"], ng: ["nigeria"],
  ke: ["kenya"], gh: ["ghana"], sa: ["saudi arabia"], kw: ["kuwait"], bh: ["bahrain"], om: ["oman"], jo: ["jordan"],
  lb: ["lebanon"], il: ["israel"], tr: ["turkey", "turkiye"], rs: ["serbia"], ua: ["ukraine"], md: ["moldova"],
  ba: ["bosnia and herzegovina", "bosnia"], mk: ["north macedonia"], al: ["albania"], me: ["montenegro"], by: ["belarus"],
  ru: ["russia"], ge: ["georgia"], am: ["armenia"], az: ["azerbaijan"], kz: ["kazakhstan"],
};

/** Cities that locations sometimes give without a country ("Greater Paris Metropolitan Region"). */
const CITIES: Record<string, string> = {
  london: "gb", manchester: "gb", edinburgh: "gb", paris: "fr", berlin: "de", munich: "de", munchen: "de", hamburg: "de",
  frankfurt: "de", amsterdam: "nl", rotterdam: "nl", eindhoven: "nl", utrecht: "nl", "the hague": "nl", dublin: "ie",
  madrid: "es", barcelona: "es", lisbon: "pt", lisboa: "pt", porto: "pt", stockholm: "se", copenhagen: "dk", helsinki: "fi",
  oslo: "no", zurich: "ch", geneva: "ch", vienna: "at", wien: "at", warsaw: "pl", warszawa: "pl", krakow: "pl", prague: "cz",
  praha: "cz", brussels: "be", milan: "it", milano: "it", rome: "it", tallinn: "ee", dubai: "ae", "abu dhabi": "ae",
  doha: "qa", vancouver: "ca",
};

// The other spellings of a city already in the list.
const SPELLINGS = new Set(["munchen", "lisboa", "wien", "warszawa", "praha", "milano"]);
/** Cities to suggest while you type a place: any other city can be typed with its country. */
export const KNOWN_CITIES = Object.entries(CITIES)
  .filter(([name]) => !SPELLINGS.has(name))
  .map(([name, country]) => ({ name: name.replace(/\b\w/g, (c) => c.toUpperCase()), country }));

const BY_NAME = new Map(Object.entries(NAMES).flatMap(([code, names]) => names.map((n) => [n, code] as const)));

/** Every word of every country and city name above: "abu", "dhabi", "united", "kingdom"… */
export const PLACE_WORDS = new Set([...BY_NAME.keys(), ...Object.keys(CITIES)].flatMap((name) => name.split(" ")));

/** Europe's countries: the EU, the UK, Switzerland, Norway, Iceland and Liechtenstein. */
export const EUROPE = ["at", "be", "bg", "hr", "cy", "cz", "dk", "ee", "fi", "fr", "de", "gr", "hu", "ie", "it", "lv", "lt", "lu", "mt", "nl", "pl", "pt", "ro", "sk", "si", "es", "se", "gb", "ch", "no", "is", "li"];

export const countryName = (code: string) => {
  const name = NAMES[code]?.[0];
  return name ? name.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bUk\b/, "UK").replace(/ And /g, " and ") : code.toUpperCase();
};

const WITH_THE = new Set(["nl", "gb", "us", "ae", "ph"]);
/** A country's name inside a sentence: "in the Netherlands", "in Spain". */
export const countryInText = (code: string) => `${WITH_THE.has(code) ? "the " : ""}${countryName(code)}`;

/** The country with this name, in any spelling the app knows: "Nederland" → "nl". */
export const countryCode = (name: string): string | undefined => BY_NAME.get(normalize(name));

/** The country codes a location names, most specific part last: "Amsterdam, North Holland, Netherlands" → ["nl"]. */
export function countriesIn(location: string | null): string[] {
  if (!location) return [];
  const parts = location.split(/[,;/|()]| - /).map((p) => normalize(p)).filter(Boolean);
  const found = new Set<string>();
  for (const part of parts) {
    const code = BY_NAME.get(part) ?? CITIES[part];
    if (code) found.add(code);
  }
  if (found.size === 0) {
    const all = normalize(location);
    for (const [city, code] of Object.entries(CITIES)) if (new RegExp(`\\b${city}\\b`).test(all)) found.add(code);
  }
  return [...found];
}

/** Every country a free text names anywhere in it: "Fully remote within South Africa only" → ["za"]. */
export function countriesMentioned(text: string): string[] {
  const all = ` ${normalize(text)} `;
  const found = new Set<string>();
  for (const [name, code] of BY_NAME) if (all.includes(` ${name} `)) found.add(code);
  for (const [city, code] of Object.entries(CITIES)) if (all.includes(` ${city} `)) found.add(code);
  return [...found];
}

/** Every country the app knows, by name, for picking one. */
export const COUNTRIES = Object.keys(NAMES)
  .map((code) => ({ code, name: countryName(code) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Where jobs may be: whole countries, countries that count only in some cities, and whether remote jobs count. */
export interface Places {
  countries: Set<string>;
  /** Country code → its cities that count, normalized: ca → ["vancouver"]. */
  cities: Map<string, string[]>;
  remote: boolean;
  /** The country you live in: a remote job open there counts. */
  home?: string;
}

/** One of your places, or the country you live in (for remote jobs). A country listed only by its cities doesn't count whole. */
export const isYourPlace = (code: string, places: Places) => places.countries.has(code) || code === places.home;

/** True for locations that name a region rather than a country: "European Union", "EMEA", "Europe". */
export const namesEurope = (location: string | null) => /\b(european union|europe|emea|eea)\b/.test(normalize(location ?? ""));

/**
 * Whether a job is in your places: "in" (one of them, or a remote job when remote jobs count), "out" (only
 * other countries), or "unknown" (no country found). Remote jobs listed only elsewhere are "remote-elsewhere".
 * A job in Europe as a whole ("EMEA") is in when your places have a European country.
 */
export function placeOf(
  job: { location: string | null; countries: string[]; cities?: string[]; workMode: string | null },
  places: Places,
): "in" | "out" | "unknown" | "remote-elsewhere" {
  const countries = job.countries.length ? job.countries : countriesIn(job.location);
  const where = ` ${normalize(job.location ?? "")} `;
  const inCity = (c: string) => (places.cities.get(c) ?? []).some((city) => where.includes(` ${city} `) || (job.cities ?? []).some((x) => normalize(x) === city));
  const inside = countries.some((c) => places.countries.has(c) || inCity(c));
  if (inside || (namesEurope(job.location) && EUROPE.some((c) => places.countries.has(c)))) return "in";
  if (job.workMode === "remote") {
    if (!places.remote) return countries.length ? "out" : "unknown";
    return countries.length && !(places.home && countries.includes(places.home)) ? "remote-elsewhere" : "in";
  }
  if (countries.length === 0) return "unknown";
  return "out";
}
