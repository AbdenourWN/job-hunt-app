/** What the Activity page reads: the runs, every Claude request, and what Claude cost per day and per purpose. */
import { and, desc, eq, gte, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { startOfDay } from "@/claude/limits";
import type { FindWay } from "@/companies/find-prompt";
import { FIT_BATCH } from "@/fit/prompt";
import { usd } from "@/lib/format";
import type { SortInfo } from "@/lib/sort";
import type { AppDb } from "./client";
import { claudeCalls, runs, type RunStatus } from "./schema";

export type ClaudeCall = typeof claudeCalls.$inferSelect;

type Sort = Pick<SortInfo, "key" | "dir">;

/** A column of a list's query the way it is sorted. Blanks go last either way. `dir` is only ever "asc" or "desc". */
const ordered = (column: SQLWrapper, sort: Sort): SQL => sql`${column} ${sql.raw(sort.dir)} nulls last`;

export interface RunFilters {
  kind?: string;
  status?: RunStatus;
}

const runsMatching = ({ kind, status }: RunFilters) => and(kind ? eq(runs.kind, kind) : undefined, status ? eq(runs.status, status) : undefined);

const RUN_COLUMNS: Record<string, SQLWrapper> = {
  started: sql`coalesce(${runs.startedAt}, ${runs.queuedAt})`,
  run: runs.kind,
  status: runs.status,
  took: sql`julianday(${runs.finishedAt}) - julianday(${runs.startedAt})`,
};

export interface CallFilters {
  purpose?: string;
  model?: string;
  /** Whether the request worked. */
  ok?: boolean;
}

const callsMatching = ({ purpose, model, ok }: CallFilters) =>
  and(purpose ? eq(claudeCalls.purpose, purpose) : undefined, model ? eq(claudeCalls.model, model) : undefined, ok === undefined ? undefined : eq(claudeCalls.ok, ok));

const CALL_COLUMNS: Record<string, SQLWrapper> = {
  when: claudeCalls.startedAt,
  for: claudeCalls.purpose,
  model: claudeCalls.model,
  fresh: claudeCalls.inputTokens,
  cached: claudeCalls.cacheReadTokens,
  saved: claudeCalls.cacheWriteTokens,
  output: claudeCalls.outputTokens,
  time: claudeCalls.durationMs,
  cost: claudeCalls.costUsd,
};

/** One page of the runs, newest first. */
export function latestRuns(db: AppDb, limit = 30, offset = 0, filters: RunFilters = {}, sort: Sort = { key: "started", dir: "desc" }) {
  return db.select().from(runs).where(runsMatching(filters)).orderBy(ordered(RUN_COLUMNS[sort.key] ?? RUN_COLUMNS.started, sort), desc(runs.id)).limit(limit).offset(offset).all();
}

export const countRuns = (db: AppDb, filters: RunFilters = {}) => db.select({ n: sql<number>`count(*)` }).from(runs).where(runsMatching(filters)).get()!.n;

/** The kinds of run there have been, for the filter. */
export const runKinds = (db: AppDb) => db.selectDistinct({ kind: runs.kind }).from(runs).all().map((r) => r.kind).sort();

/** One page of the Claude requests, newest first. */
export function latestCalls(db: AppDb, limit = 30, offset = 0, filters: CallFilters = {}, sort: Sort = { key: "when", dir: "desc" }): ClaudeCall[] {
  return db.select().from(claudeCalls).where(callsMatching(filters)).orderBy(ordered(CALL_COLUMNS[sort.key] ?? CALL_COLUMNS.when, sort), desc(claudeCalls.id)).limit(limit).offset(offset).all();
}

export const countCalls = (db: AppDb, filters: CallFilters = {}) => db.select({ n: sql<number>`count(*)` }).from(claudeCalls).where(callsMatching(filters)).get()!.n;

/** What Claude was asked for and which models answered, for the filters. */
export function callChoices(db: AppDb): { purposes: string[]; models: string[] } {
  const purposes = db.selectDistinct({ v: claudeCalls.purpose }).from(claudeCalls).all();
  const models = db.selectDistinct({ v: claudeCalls.model }).from(claudeCalls).all();
  return { purposes: purposes.map((r) => r.v).sort(), models: models.map((r) => r.v).sort() };
}

/** What a kind of request costs lately: the average of your last 20 that worked, in dollars and seconds. Null before the first. */
function averageOf(db: AppDb, purpose: string): { usd: number; secs: number } | null {
  const rows = db
    .select({ usd: claudeCalls.costUsd, ms: claudeCalls.durationMs })
    .from(claudeCalls)
    .where(and(eq(claudeCalls.purpose, purpose), eq(claudeCalls.ok, true)))
    .orderBy(desc(claudeCalls.id))
    .limit(20)
    .all();
  if (!rows.length) return null;
  return { usd: rows.reduce((t, r) => t + r.usd, 0) / rows.length, secs: rows.reduce((t, r) => t + r.ms, 0) / rows.length / 1000 };
}

/** What a draft costs lately. Null before the first. */
export const draftAverage = (db: AppDb) => averageOf(db, "draft");

/** A draft's cost for a button: "about $0.08", from your last drafts (the first estimate before any). */
export const draftCostLabel = (db: AppDb) => `about ${usd(draftAverage(db)?.usd ?? 0.05)}`;

/** A contact search's cost for its button: from your last ones, or what the first ten cost on average. */
export const contactCostLabel = (db: AppDb) => `about ${usd(averageOf(db, "contact")?.usd ?? 0.21)}`;

/** Writing messages' cost for its button: from your last ones, or a draft's before the first. */
export const messageCostLabel = (db: AppDb) => `about ${usd(averageOf(db, "message")?.usd ?? draftAverage(db)?.usd ?? 0.05)}`;

/** Suggest fixes' cost for its button: from your last ones, or a draft's before the first. */
export const fixCostLabel = (db: AppDb) => `about ${usd(averageOf(db, "fix")?.usd ?? draftAverage(db)?.usd ?? 0.05)}`;

/**
 * What fit-checking this many jobs costs and takes. The fit check asks Claude about 15 jobs a request; each
 * request is priced and timed at the average of your last 20 (a first estimate before any).
 */
export function fitEstimate(db: AppDb, jobs: number): { requests: number; usd: number; secs: number } {
  const rows = db
    .select({ usd: claudeCalls.costUsd, ms: claudeCalls.durationMs })
    .from(claudeCalls)
    .where(and(eq(claudeCalls.purpose, "fit"), eq(claudeCalls.ok, true)))
    .orderBy(desc(claudeCalls.id))
    .limit(20)
    .all();
  const requests = Math.ceil(jobs / FIT_BATCH);
  const usdEach = rows.length ? rows.reduce((t, r) => t + r.usd, 0) / rows.length : 0.12;
  const secsEach = rows.length ? rows.reduce((t, r) => t + r.ms, 0) / rows.length / 1000 : 60;
  return { requests, usd: requests * usdEach, secs: requests * secsEach };
}

/** Fit-checking this many jobs, for a button: "about $0.12". */
export const fitCostLabel = (db: AppDb, jobs: number) => `about ${usd(fitEstimate(db, jobs).usd)}`;

/** One day's Claude cost, in dollars at API prices, by purpose. */
export interface DayCost {
  /** The local date, "2026-11-02". */
  day: string;
  draft: number;
  fit: number;
  other: number;
  requests: number;
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The last `days` days, oldest first, each with its cost by purpose; days without requests count 0. */
export function costByDay(db: AppDb, days = 14, now = new Date()): DayCost[] {
  const first = startOfDay(now);
  first.setDate(first.getDate() - (days - 1));
  const out = Array.from({ length: days }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return { day: localDay(d), draft: 0, fit: 0, other: 0, requests: 0 };
  });
  const byDay = new Map(out.map((d) => [d.day, d]));
  const calls = db.select({ startedAt: claudeCalls.startedAt, purpose: claudeCalls.purpose, cost: claudeCalls.costUsd }).from(claudeCalls).where(gte(claudeCalls.startedAt, first.toISOString())).all();
  for (const c of calls) {
    const d = byDay.get(localDay(new Date(c.startedAt)));
    if (!d) continue;
    const key = c.purpose === "draft" || c.purpose === "fit" ? c.purpose : "other";
    d[key] += c.cost;
    d.requests++;
  }
  return out;
}

/** The last 7 days in short: the total, the requests, and what one draft and one fit request cost on average. */
export function weekSummary(db: AppDb, now = new Date()) {
  const first = startOfDay(now);
  first.setDate(first.getDate() - 6);
  const calls = db.select({ purpose: claudeCalls.purpose, cost: claudeCalls.costUsd }).from(claudeCalls).where(gte(claudeCalls.startedAt, first.toISOString())).all();
  const avg = (purpose: string) => {
    const these = calls.filter((c) => c.purpose === purpose);
    return these.length ? these.reduce((s, c) => s + c.cost, 0) / these.length : null;
  };
  return { total: calls.reduce((s, c) => s + c.cost, 0), requests: calls.length, perDraft: avg("draft"), perFit: avg("fit") };
}

/** What each way to search for companies costs: from your last ones, or a first guess before any. Your own jobs are free. */
export const findCosts = (db: AppDb): Record<FindWay, number> => ({
  jobs: 0,
  quick: averageOf(db, "company-find")?.usd ?? 0.05,
  web: averageOf(db, "company-web")?.usd ?? 0.2,
  register: averageOf(db, "company-shortlist")?.usd ?? 0.04,
});

/** Researching one company, for the Research buttons: its share of a 5-company request plus a websites request, or a first guess. */
export function researchCost(db: AppDb): number {
  const research = averageOf(db, "company-research")?.usd;
  const domains = averageOf(db, "company-domains")?.usd;
  return research === undefined ? 0.015 : (research + (domains ?? 0)) / 5;
}

/** "What people say" for one company, for its button: from your last ones, or a contact search's first estimate. */
export const opinionsCostLabel = (db: AppDb) => `about ${usd(averageOf(db, "company-opinions")?.usd ?? 0.21)}`;

/** Finding people at one company (a web search), for its buttons: from your last ones, or a contact search's. */
export function peopleCost(db: AppDb): number {
  return averageOf(db, "company-people")?.usd ?? averageOf(db, "contact")?.usd ?? 0.21;
}
