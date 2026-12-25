/** Companies you may write to: finding them in your jobs and the registers, and moving them along. */
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { nextStep, rankOf, type NextUp, type PersonState } from "@/companies/next";
import { matchKey } from "@/companies/registers";
import type { AppDb } from "./client";
import { companies, companySteps, contacts, contactSearches, jobs, registerSeen, sponsors, type CompanyFit, type CompanyOpinions, type CompanySize, type CompanyStage, type DevTeam, type JobStage, type OpenRole, type RegisterCountry } from "./schema";
import { getSetting } from "./settings";

export type Company = typeof companies.$inferSelect;
export type CompanyStep = typeof companySteps.$inferSelect;

/** A job at a company, as its page lists it. */
export interface CompanyJob {
  id: number;
  title: string;
  stage: JobStage;
  score: number | null;
  sentAt: string | null;
  /** Its links: where it was found, and the other places it was seen. */
  urls: string[];
}

// Names that are a recruitment agency or a job board, not an employer: their jobs are someone else's.
const AGENCY = /\b(recruit\w*|staffing|talent|jobgether|headhunt\w*|personnel|career\w*|jobs|hiring|placements?|executive search)\b/i;

/** Your jobs with a place (in one or two countries: a "remote anywhere" job says nothing of where the company is). */
function placedJobs(db: AppDb) {
  return db
    .select({ id: jobs.id, company: jobs.company, title: jobs.title, stage: jobs.stage, fit: jobs.fit, sentAt: jobs.sentAt, dropReason: jobs.dropReason, url: jobs.url, alsoAt: jobs.alsoAt, countries: jobs.countries })
    .from(jobs)
    .where(sql`json_array_length(${jobs.countries}) between 1 and 2`)
    .orderBy(desc(jobs.id))
    .all();
}

/** Your jobs at each company, in its own country. */
export interface JobsOf {
  at(company: Pick<Company, "country" | "key">): CompanyJob[];
}

/** Your jobs grouped by company, read once: ask it for each company of a list. */
export function jobsByCompany(db: AppDb): JobsOf {
  const by = new Map<string, CompanyJob[]>();
  for (const j of placedJobs(db)) {
    const key = matchKey(j.company);
    if (!key) continue;
    const job: CompanyJob = { id: j.id, title: j.title, stage: j.stage, score: j.fit?.score ?? null, sentAt: j.sentAt, urls: [j.url, ...j.alsoAt.map((a) => a.url)] };
    for (const country of j.countries) {
      const at = `${country}|${key}`;
      const list = by.get(at);
      if (list) list.push(job);
      else by.set(at, [job]);
    }
  }
  return { at: (c) => by.get(`${c.country}|${c.key}`) ?? [] };
}

/** The best score among a company's jobs, or null when none has one. */
export const bestScore = (list: CompanyJob[]) => list.reduce<number | null>((b, j) => (j.score !== null && (b === null || j.score > b) ? j.score : b), null);

/** A company found in your jobs: its most used name, how many jobs and their best score. */
export interface JobCandidate {
  country: string;
  name: string;
  key: string;
  jobs: number;
  best: number | null;
}

/** The names of every company you have, in any country, cleaned for matching: a search never adds one twice. */
export const knownKeys = (db: AppDb): Set<string> => new Set(db.select({ key: companies.key }).from(companies).all().map((c) => c.key));

export const isAgency = (name: string) => AGENCY.test(name);

/**
 * The employers of your jobs in these countries that aren't companies yet: no recruitment agencies, nothing dropped
 * as spam. The best job score first, then the most jobs. One in several of the countries counts for the first of them.
 */
export function jobCandidates(db: AppDb, countries: string[]): JobCandidate[] {
  const known = knownKeys(db);
  const by = new Map<string, { country: string; names: Map<string, number>; jobs: number; best: number | null }>();
  for (const j of placedJobs(db)) {
    const country = countries.find((c) => j.countries.includes(c));
    if (!country) continue;
    const name = j.company.trim();
    const key = matchKey(name);
    if (!key || known.has(key) || isAgency(name) || /scam|spam/i.test(j.dropReason ?? "")) continue;
    const entry = by.get(key) ?? { country, names: new Map(), jobs: 0, best: null };
    if (countries.indexOf(country) < countries.indexOf(entry.country)) entry.country = country;
    entry.names.set(name, (entry.names.get(name) ?? 0) + 1);
    entry.jobs++;
    const score = j.fit?.score ?? null;
    if (score !== null && (entry.best === null || score > entry.best)) entry.best = score;
    by.set(key, entry);
  }
  return [...by.entries()]
    .map(([key, e]) => ({ country: e.country, key, name: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0], jobs: e.jobs, best: e.best }))
    .sort((a, b) => (b.best ?? -1) - (a.best ?? -1) || b.jobs - a.jobs);
}

/**
 * Picks `most` of these (best first), fairly: two in three from the focus countries, one country after the other, and
 * the rest from the best anywhere else. When one side runs out, the other fills its places.
 */
export function spread<T extends { country: string }>(list: T[], focus: string[], most: number): T[] {
  const picked = new Set<T>();
  const queues = focus.map((c) => list.filter((x) => x.country === c));
  const elsewhere = list.filter((x) => !focus.includes(x.country));
  const forFocus = Math.max(Math.ceil((most * 2) / 3), most - elsewhere.length);
  while (picked.size < forFocus && queues.some((q) => q.length)) {
    for (const q of queues) if (picked.size < forFocus && q.length) picked.add(q.shift()!);
  }
  for (const x of elsewhere) if (picked.size < most) picked.add(x);
  return [...picked];
}

/** Register entries no company search has shown Claude yet, and that aren't companies already. */
export function unseenSponsors(db: AppDb, country: RegisterCountry): { name: string; key: string; number: string | null; town: string | null }[] {
  return db
    .select({ name: sponsors.name, key: sponsors.key, number: sponsors.number, town: sponsors.town })
    .from(sponsors)
    .where(
      and(
        eq(sponsors.country, country),
        sql`${sponsors.key} <> ''`,
        sql`not exists (select 1 from ${registerSeen} where ${registerSeen.country} = ${country} and ${registerSeen.key} = ${sponsors.key})`,
        sql`not exists (select 1 from ${companies} where ${companies.country} = ${country} and ${companies.key} = ${sponsors.key})`,
      ),
    )
    .all();
}

/** Remembers that Claude was shown these register names, so they aren't offered again. */
export function markSeen(db: AppDb, country: RegisterCountry, keys: string[]) {
  for (let i = 0; i < keys.length; i += 500) {
    const batch = keys.slice(i, i + 500).map((key) => ({ country, key }));
    if (batch.length) db.insert(registerSeen).values(batch).onConflictDoNothing().run();
  }
}

export type NewCompany = Omit<typeof companies.$inferInsert, "id" | "stage" | "createdAt" | "updatedAt">;

/** Adds companies, skipping one already there (same country and name). Returns how many were added. */
export function addCompanies(db: AppDb, list: NewCompany[]): number {
  let added = 0;
  for (const c of list) added += db.insert(companies).values(c).onConflictDoNothing().run().changes;
  return added;
}

export function getCompany(db: AppDb, id: number): Company | undefined {
  return db.select().from(companies).where(eq(companies.id, id)).get();
}

/** Every company, newest first. */
export const listCompanies = (db: AppDb): Company[] => db.select().from(companies).orderBy(desc(companies.id)).all();

export function stepsOf(db: AppDb, companyId: number): CompanyStep[] {
  return db.select().from(companySteps).where(eq(companySteps.companyId, companyId)).orderBy(asc(companySteps.id)).all();
}

/** How many companies wait at "found", where you look at them first: the menu's count. */
export function foundCount(db: AppDb): number {
  return db.select({ n: sql<number>`count(*)` }).from(companies).where(eq(companies.stage, "found")).get()?.n ?? 0;
}

/** Moves a company to a stage, or adds a note alone (stage null). */
export function addCompanyStep(db: AppDb, companyId: number, step: { stage: CompanyStage | null; note: string | null }, at = new Date()) {
  if (!getCompany(db, companyId)) throw new Error("That company no longer exists.");
  const updatedAt = at.toISOString();
  db.transaction((tx) => {
    tx.insert(companySteps).values({ companyId, stage: step.stage, note: step.note, createdAt: updatedAt }).run();
    tx.update(companies)
      .set({ updatedAt, ...(step.stage ? { stage: step.stage } : {}) })
      .where(eq(companies.id, companyId))
      .run();
  });
}

/** Takes a step back out: the company goes back to the stage of its last move left, or "found". */
export function removeCompanyStep(db: AppDb, stepId: number) {
  const step = db.select().from(companySteps).where(eq(companySteps.id, stepId)).get();
  if (!step) return;
  db.transaction((tx) => {
    tx.delete(companySteps).where(eq(companySteps.id, stepId)).run();
    const last = tx
      .select({ stage: companySteps.stage })
      .from(companySteps)
      .where(and(eq(companySteps.companyId, step.companyId), sql`${companySteps.stage} is not null`))
      .orderBy(desc(companySteps.id))
      .get();
    tx.update(companies)
      .set({ stage: last?.stage ?? "found" })
      .where(eq(companies.id, step.companyId))
      .run();
  });
}

/** The sites contact searches found for these jobs: the company's own, as Claude found it. */
export function contactSites(db: AppDb, jobIds: number[]): string[] {
  if (!jobIds.length) return [];
  const rows = db.select({ website: contactSearches.website }).from(contactSearches).where(and(inArray(contactSearches.jobId, jobIds), isNotNull(contactSearches.website))).all();
  return [...new Set(rows.map((r) => r.website!))];
}

/** Keeps a company's site: checked when its home page named the company, or when you gave it. */
export function saveWebsite(db: AppDb, id: number, website: string | null, checked: boolean) {
  db.update(companies).set({ website, websiteChecked: checked }).where(eq(companies.id, id)).run();
}

export interface Research {
  summary: string;
  devTeam: DevTeam;
  devEvidence: string;
  fit: CompanyFit;
  board: string | null;
  roles: OpenRole[];
  roleCount: number | null;
  sponsorEvidence: { quote: string; url: string } | null;
  size: CompanySize | null;
  note: string | null;
}

/** What reading its site gave, with no AI: kept when nothing there says it hires in your field, so it isn't paid for. */
export function saveSiteRead(db: AppDb, id: number, r: Pick<Research, "board" | "roleCount" | "note">, at = new Date()) {
  db.update(companies).set({ board: r.board, roleCount: r.roleCount, researchNote: r.note, siteReadAt: at.toISOString() }).where(eq(companies.id, id)).run();
}

/**
 * Saves what the research found. Words on its pages about visas make an unknown sponsor "likely"; the register
 * still counts first. A company at "found" moves to "researched".
 */
export function saveResearch(db: AppDb, id: number, r: Research, at = new Date()) {
  const company = getCompany(db, id);
  if (!company) return;
  db.update(companies)
    .set({
      summary: r.summary,
      devTeam: r.devTeam,
      devEvidence: r.devEvidence,
      fit: r.fit,
      board: r.board,
      roles: r.roles,
      roleCount: r.roleCount,
      sponsorEvidence: r.sponsorEvidence,
      sponsor: company.sponsor === "unknown" && r.sponsorEvidence ? "likely" : company.sponsor,
      size: r.size ?? company.size,
      researchNote: r.note,
      researchedAt: at.toISOString(),
      siteReadAt: at.toISOString(),
      ...(company.stage === "found" ? { stage: "researched" as const, updatedAt: at.toISOString() } : {}),
    })
    .where(eq(companies.id, id))
    .run();
}

const inCountry = (country: string | null) => (country ? eq(companies.country, country) : undefined);

/**
 * The companies not researched yet, in one country or all of them, oldest first: what "Research" works through. One
 * whose site showed no sign of your field waits for you to ask on its own page.
 */
export function unresearched(db: AppDb, country: string | null): number[] {
  return db
    .select({ id: companies.id })
    .from(companies)
    .where(and(inCountry(country), isNull(companies.researchedAt), isNull(companies.siteReadAt), sql`${companies.stage} <> 'no'`))
    .orderBy(asc(companies.id))
    .all()
    .map((c) => c.id);
}

/** Keeps what people say about a company, replacing the last search. */
export function saveOpinions(db: AppDb, id: number, opinions: CompanyOpinions) {
  db.update(companies).set({ opinions }).where(eq(companies.id, id)).run();
}

/**
 * The researched companies (of one country or all) with no people search yet, best fit first, that aren't put aside
 * and hire in your field or may: what "Find people for the top N" works through.
 */
export function topWithoutPeople(db: AppDb, country: string | null, how: number): number[] {
  return db
    .select({ id: companies.id, fit: companies.fit })
    .from(companies)
    .where(
      and(
        inCountry(country),
        isNotNull(companies.fit),
        sql`${companies.stage} not in ('later', 'no')`,
        sql`coalesce(${companies.devTeam}, 'unknown') <> 'no'`,
        sql`not exists (select 1 from ${contactSearches} where ${contactSearches.companyId} = ${companies.id})`,
      ),
    )
    .all()
    .sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0))
    .slice(0, how)
    .map((c) => c.id);
}

/**
 * "Write to these next": the companies most worth your time now, each with its one next step. Replies and follow-ups
 * that are due count for most, then the fit (src/companies/next.ts). `visa` is whether you may need one sponsored.
 */
export function nextUp(db: AppDb, all: Company[], jobsOf: JobsOf, opts: { visa: boolean; most?: number; now?: Date }): NextUp[] {
  const people = new Map<number, PersonState[]>();
  for (const p of db.select({ companyId: contacts.companyId, name: contacts.name, emailStatus: contacts.emailStatus, written: sql<number>`${contacts.messages} is not null` }).from(contacts).where(isNotNull(contacts.companyId)).orderBy(asc(contacts.id)).all()) {
    people.set(p.companyId!, [...(people.get(p.companyId!) ?? []), { name: p.name, canEmail: p.emailStatus === "valid", written: !!p.written }]);
  }
  const searched = new Set(db.select({ id: contactSearches.companyId }).from(contactSearches).where(isNotNull(contactSearches.companyId)).all().map((s) => s.id!));
  const { sizes } = getSetting(db, "companyPrefs");
  return all
    .flatMap((company): NextUp[] => {
      const next = nextStep(company, searched.has(company.id) ? (people.get(company.id) ?? []) : null, opts.now);
      if (!next) return [];
      const rank = rankOf(company, next.step, { bestJob: bestScore(jobsOf.at(company)), visa: opts.visa, sizes });
      return rank === null ? [] : [{ company, ...next, rank }];
    })
    .sort((a, b) => b.rank - a.rank || a.company.id - b.company.id)
    .slice(0, opts.most ?? 5);
}
