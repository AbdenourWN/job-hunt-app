/** The sponsor registers as last read, and matching a company's name with them. */
import { and, eq, like, sql } from "drizzle-orm";
import { matchKey, REGISTERS, type Reading } from "@/companies/registers";
import type { AppDb } from "./client";
import { REGISTER_COUNTRIES, sponsors, type CompanySponsor, type RegisterCountry } from "./schema";
import { getSetting, setSetting } from "./settings";

/** Replaces a country's register with a new reading, in one transaction: a failed refresh keeps the old one. */
export function saveRegister(db: AppDb, country: RegisterCountry, reading: Reading, at = new Date()) {
  db.transaction((tx) => {
    tx.delete(sponsors).where(eq(sponsors.country, country)).run();
    for (let i = 0; i < reading.sponsors.length; i += 500) {
      const batch = reading.sponsors.slice(i, i + 500).map((s) => ({ country, name: s.name, key: matchKey(s.name), number: s.number, town: s.town }));
      tx.insert(sponsors).values(batch).run();
    }
  });
  setSetting(db, "registers", { ...getSetting(db, "registers"), [country]: { fetchedAt: at.toISOString(), listedOn: reading.listedOn, count: reading.sponsors.length } });
}

/** True when the app has no copy of this register, or one older than the register's refresh interval. */
export function registerStale(db: AppDb, country: RegisterCountry, at = new Date()): boolean {
  const state = getSetting(db, "registers")[country];
  return !state || at.getTime() - new Date(state.fetchedAt).getTime() >= REGISTERS[country].everyDays * 86_400_000;
}

export interface SponsorMatch {
  sponsor: Exclude<CompanySponsor, "unknown">;
  /** The register entry, as listed. */
  name: string;
  number: string | null;
  town: string | null;
  /** How many entries matched: a company can be listed under several names. */
  count: number;
}

/**
 * The register entry for a company name, if there is one. "register" when the cleaned names are the same;
 * "similar" when a listed name starts with it ("Globex" and "Globex Engineering B.V."), which you confirm.
 * Names shorter than 4 letters only match exactly.
 */
export function sponsorMatch(db: AppDb, country: RegisterCountry, company: string): SponsorMatch | null {
  const key = matchKey(company);
  if (!key) return null;
  const exact = db.select().from(sponsors).where(and(eq(sponsors.country, country), eq(sponsors.key, key))).all();
  if (exact.length) return { sponsor: "register", name: exact[0].name, number: exact[0].number, town: exact[0].town, count: exact.length };
  if (key.length < 4) return null;
  const close = db
    .select()
    .from(sponsors)
    .where(and(eq(sponsors.country, country), like(sponsors.key, `${key.replace(/[%_]/g, "")} %`)))
    .limit(20)
    .all();
  return close.length ? { sponsor: "similar", name: close[0].name, number: close[0].number, town: close[0].town, count: close.length } : null;
}

/** The register countries among a job's countries, when it is in one or two places only (not a "remote anywhere" job). */
export function registerCountriesOf(countries: string[]): RegisterCountry[] {
  return countries.length > 2 ? [] : REGISTER_COUNTRIES.filter((c) => countries.includes(c));
}

/** How many sponsors each register holds now. */
export function registerCounts(db: AppDb): Record<RegisterCountry, number> {
  const rows = db.select({ country: sponsors.country, n: sql<number>`count(*)` }).from(sponsors).groupBy(sponsors.country).all();
  return { nl: 0, gb: 0, ...Object.fromEntries(rows.map((r) => [r.country, r.n])) };
}
