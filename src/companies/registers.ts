/**
 * The government registers of visa sponsors: who they are, how to read them and how to match a company's name
 * with them. Both are public. The Dutch one (IND) is a web page with one table, updated monthly; the UK one
 * (Home Office) is a CSV file linked from its page, updated most working days, under the Open Government Licence.
 * Neither says what a company does: being listed only says it can sponsor a visa.
 */
import { loadHtml } from "@/lib/html";
import type { RegisterCountry } from "@/db/schema";
import { companyKey } from "@/lib/text";

export interface Register {
  /** Its name, for the screens. */
  name: string;
  /** The page that lists it (the Dutch one) or links its file (the UK one). */
  page: string;
  /** How old a copy may get before a company search reads it again. */
  everyDays: number;
  country: string;
}

export const REGISTERS: Record<RegisterCountry, Register> = {
  nl: { name: "IND register of recognised sponsors", page: "https://ind.nl/en/public-register-recognised-sponsors/public-register-work", everyDays: 30, country: "the Netherlands" },
  gb: { name: "Home Office register of licensed sponsors", page: "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers", everyDays: 7, country: "the UK" },
};

/** One sponsor as the register lists it. */
export interface Listed {
  name: string;
  /** The KvK number, in the Dutch register. */
  number: string | null;
  /** The town, in the UK register. */
  town: string | null;
}

/** What one reading of a register gave: its sponsors, and the day it says it was updated (YYYY-MM-DD). */
export interface Reading {
  listedOn: string | null;
  sponsors: Listed[];
}

// Words a register adds to a name that a job site leaves out: cooperative forms, a country, a region.
const REGISTER_NOISE = /\b(cooperatieve|cooperatief|ua|nederland|netherlands|holland|europe|emea|benelux|uk|the)\b/g;

/**
 * A name cleaned for matching a company with the register: no legal form, no country, nothing in brackets.
 * "Huawei Technologies (Netherlands) B.V." gives "huawei technologies"; "Coöperatieve Globex U.A." gives
 * "globex". A UK sponsor "trading as" another name is matched by that name.
 */
export function matchKey(name: string): string {
  const traded = name.split(/\s+t\/a\s+/i).at(-1) ?? name;
  return companyKey(traded.replace(/\([^)]*\)/g, " ").replace(/\./g, "")).replace(REGISTER_NOISE, " ").replace(/\s+/g, " ").trim();
}

/** "3 November 2026" as 2026-11-03; null when it isn't a date. */
function isoDay(text: string): string | null {
  const at = new Date(`${text} UTC`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString().slice(0, 10);
}

/** The Dutch register page: its table of organisations and KvK numbers. Throws when the table isn't there any more. */
export function parseInd(html: string): Reading {
  const $ = loadHtml(html);
  const sponsors: Listed[] = [];
  $("table tbody tr").each((_, row) => {
    const name = $(row).find("th").first().text().replace(/\s+/g, " ").trim();
    const number = $(row).find("td").first().text().trim();
    if (name) sponsors.push({ name, number: /^\d+$/.test(number) ? number : null, town: null });
  });
  if (!sponsors.length) throw new Error("The IND register page has no sponsors table any more: its layout may have changed.");
  const updated = /last updated on (\d{1,2} [A-Za-z]+ \d{4})/i.exec($.root().text());
  return { listedOn: updated ? isoDay(updated[1]) : null, sponsors };
}

/** The CSV file's address on the UK register page: it changes with every update. */
export function ukFileLink(html: string): string | null {
  return /https:\/\/assets\.publishing\.service\.gov\.uk\/media\/[^"'\s<>]+\.csv/.exec(html)?.[0] ?? null;
}

/** A CSV text's rows, quoted fields included ("Smith, Jones & Co" stays one field). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/**
 * The UK register's CSV: the organisations licensed for the Skilled Worker route, the one a developer's visa
 * goes through, each once. Throws when its columns aren't the expected ones.
 */
export function parseUk(text: string, fileName = ""): Reading {
  const [head, ...rows] = csvRows(text.replace(/^﻿/, ""));
  const at = (label: string) => head?.findIndex((h) => h.trim().toLowerCase() === label) ?? -1;
  const [name, town, route] = [at("organisation name"), at("town/city"), at("route")];
  if (name < 0 || route < 0) throw new Error("The UK register file doesn't have its usual columns any more.");
  const seen = new Set<string>();
  const sponsors: Listed[] = [];
  for (const r of rows) {
    const listed = r[name]?.replace(/\s+/g, " ").trim();
    if (!listed || !/skilled worker/i.test(r[route] ?? "") || seen.has(listed)) continue;
    seen.add(listed);
    sponsors.push({ name: listed, number: null, town: r[town]?.trim() || null });
  }
  if (!sponsors.length) throw new Error("The UK register file lists no Skilled Worker sponsors: its format may have changed.");
  const day = /(\d{4}-\d{2}-\d{2})\.csv$/.exec(fileName)?.[1] ?? null;
  return { listedOn: day, sponsors };
}

export type Fetcher = (url: string) => Promise<Response>;

const get = async (fetcher: Fetcher, url: string): Promise<string> => {
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}.`);
  return res.text();
};

/** Reads a register from its official site: one request for the Dutch page; the UK page, then its file. */
export async function fetchRegister(country: RegisterCountry, fetcher: Fetcher = (url) => fetch(url, { signal: AbortSignal.timeout(120_000) })): Promise<Reading> {
  const page = await get(fetcher, REGISTERS[country].page);
  if (country === "nl") return parseInd(page);
  const file = ukFileLink(page);
  if (!file) throw new Error("The UK register page doesn't link its CSV file any more: its layout may have changed.");
  return parseUk(await get(fetcher, file), file);
}
