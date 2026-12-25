/**
 * What your sent applications say about what works: replies and rejections by how the CV was made and by fit score.
 * Replies are rare, so a difference is only called one when luck is an unlikely explanation. Rates count only
 * applications sent three weeks ago or more: newer ones haven't had their chance, and a new way of making CVs would
 * look worse only for being new.
 */
import { and, asc, inArray, isNotNull, sql } from "drizzle-orm";
import { QUIET_DAYS } from "./applications";
import type { AppDb } from "./client";
import { applicationSteps, drafts, jobs } from "./schema";

/** replied: a person wrote back, even when a rejection followed. silent: nothing for three weeks. waiting: nothing yet, sent later than that. */
export const OUTCOMES = ["replied", "rejected", "silent", "waiting"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface ResultGroup {
  id: string;
  label: string;
  sent: number;
  outcomes: Record<Outcome, number>;
  /** Of the replied ones, how many got as far as an interview or an offer. */
  interviews: number;
  /** The ones sent three weeks ago or more, which the rates and the comparisons count. */
  old: { sent: number; replied: number; rejected: number };
}

export interface Results {
  sent: number;
  outcomes: Record<Outcome, number>;
  byCv: ResultGroup[];
  byScore: ResultGroup[];
}

const CV_GROUPS = [
  { id: "tailored", label: "Tailored CV" },
  { id: "lines", label: "Your CV's lines" },
  { id: "none", label: "No draft from the app" },
];
const SCORE_GROUPS = [
  { id: "80", label: "80 or more", from: 80 },
  { id: "70", label: "70 to 79", from: 70 },
  { id: "60", label: "60 to 69", from: 60 },
  { id: "0", label: "Under 60", from: 0 },
  { id: "none", label: "No score", from: null },
];

export function results(db: AppDb, now = new Date()): Results {
  const sent = db.select({ id: jobs.id, sentAt: jobs.sentAt, fit: jobs.fit }).from(jobs).where(isNotNull(jobs.sentAt)).all();
  const ids = sent.map((j) => j.id);
  const steps = ids.length ? db.select({ jobId: applicationSteps.jobId, stage: applicationSteps.stage }).from(applicationSteps).where(and(inArray(applicationSteps.jobId, ids), isNotNull(applicationSteps.stage))).all() : [];
  const made = ids.length ? db.select({ jobId: drafts.jobId, createdAt: drafts.createdAt, tailored: sql<number>`${drafts.tailored} is not null` }).from(drafts).where(inArray(drafts.jobId, ids)).orderBy(asc(drafts.id)).all() : [];
  const oldSince = new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString();

  const rows = sent.map((job) => {
    const stages = steps.filter((s) => s.jobId === job.id).map((s) => s.stage);
    const interview = stages.some((s) => s === "interview" || s === "offer");
    const old = job.sentAt! <= oldSince;
    const outcome: Outcome = interview || stages.includes("heard") ? "replied" : stages.includes("rejected") ? "rejected" : old ? "silent" : "waiting";
    // The draft you had when you sent it, not one made since.
    const used = made.findLast((d) => d.jobId === job.id && d.createdAt <= job.sentAt!);
    const score = job.fit?.score;
    return { outcome, interview, old, cv: used ? (used.tailored ? "tailored" : "lines") : "none", score: score === undefined ? "none" : SCORE_GROUPS.find((g) => g.from !== null && score >= g.from)!.id };
  });

  type Row = (typeof rows)[number];
  const tally = (list: Row[]) => Object.fromEntries(OUTCOMES.map((o) => [o, list.filter((r) => r.outcome === o).length])) as Record<Outcome, number>;
  const group = (groups: { id: string; label: string }[], key: "cv" | "score") =>
    groups.flatMap(({ id, label }): ResultGroup[] => {
      const list = rows.filter((r) => r[key] === id);
      if (!list.length) return [];
      const old = list.filter((r) => r.old);
      const { replied, rejected } = tally(old);
      return [{ id, label, sent: list.length, outcomes: tally(list), interviews: list.filter((r) => r.interview).length, old: { sent: old.length, replied, rejected } }];
    });
  return { sent: rows.length, outcomes: tally(rows), byCv: group(CV_GROUPS, "cv"), byScore: group(SCORE_GROUPS, "score") };
}

/** The range the true rate is likely in (Wilson, 95%), as fractions: 1 of 16 can be anything from 1% to 28%. */
export function likelyRange(hits: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96;
  const p = hits / n;
  const mid = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const at = (x: number) => Math.min(1, Math.max(0, x / (1 + (z * z) / n)));
  return [at(mid - spread), at(mid + spread)];
}

/** How likely a gap this big is by luck alone, for a of n against b of m (Fisher's exact test, two-sided). */
export function byLuck(a: number, n: number, b: number, m: number): number {
  const logs = [0];
  for (let i = 1; i <= n + m; i++) logs.push(logs[i - 1] + Math.log(i));
  const choose = (x: number, y: number) => logs[x] - logs[y] - logs[x - y];
  const chance = (k: number) => Math.exp(choose(n, k) + choose(m, a + b - k) - choose(n + m, a + b));
  const seen = chance(a);
  let sum = 0;
  for (let k = Math.max(0, a + b - m); k <= Math.min(n, a + b); k++) if (chance(k) <= seen * (1 + 1e-9)) sum += chance(k);
  return Math.min(1, sum);
}

/** Several groups are compared at once, so one has to stand out more than the usual 5%. */
const UNLIKELY = 0.01;
/** Under this many replies in all, there's nothing to compare yet. */
export const FEW_REPLIES = 10;

export interface StandOut {
  group: ResultGroup;
  hits: number;
  of: number;
  restHits: number;
  restOf: number;
  more: boolean;
}

/** The group whose replies (or rejections) differ most from all the others together, or null when luck could explain every gap. */
export function standsOut(groups: ResultGroup[], what: "replied" | "rejected"): StandOut | null {
  const total = groups.reduce((n, g) => n + g.old.sent, 0);
  const allHits = groups.reduce((n, g) => n + g.old[what], 0);
  const found = groups
    .map((group) => {
      const [hits, of] = [group.old[what], group.old.sent];
      const [restHits, restOf] = [allHits - hits, total - of];
      return { group, hits, of, restHits, restOf, more: hits * restOf > restHits * of, luck: of && restOf ? byLuck(hits, of, restHits, restOf) : 1 };
    })
    .sort((a, b) => a.luck - b.luck)[0];
  if (!found || found.luck >= UNLIKELY) return null;
  const { group, hits, of, restHits, restOf, more } = found;
  return { group, hits, of, restHits, restOf, more };
}
