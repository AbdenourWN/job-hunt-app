/**
 * The open-odds model: the chance, 0 to 100, that a posting is still open. Its numbers come from this app's own jobs
 * (scripts/fit-freshness.ts asks freehire which of them closed, and prints new values when you run it again).
 *
 * S(a), the share of postings still open at age a days, is log-logistic: S = σ(B0 + B1·ln(1 + a) + B_REPOSTED·r),
 * r being 1 for a posting reposted more than once. When nothing confirms a posting live, its odds are S(age).
 *
 * When freehire saw it live u days ago, two things are weighed (Bayes' rule):
 * - it was open then, so it is open now with chance c = S(age) / S(age - u);
 * - freehire hasn't marked it closed: a closed posting stays unmarked u days after its last sighting with chance
 *   LAG_LEFT(u), and an open one goes u days unseen with chance QUIET(u). Odds = c·QUIET / (c·QUIET + (1-c)·LAG_LEFT).
 * Seen today, that is about 100%; unseen for long while freehire usually notices a closing within days, it falls.
 * Only postings freehire looks at again count as confirmed: freehire never re-reads some sources, and those keep the
 * date it first saw them, so "open" from them says nothing.
 */

/** Fitted on 2026-11-25 to FITTED_ON postings freehire looks at again, 334 of them closed. */
export const B0 = 3.6974;
export const B1 = -0.9915;
export const B_REPOSTED = -0.6078;
export const FITTED_ON = 1040;
/** Days since the last sighting where LAG_LEFT and QUIET are measured; between two steps they are interpolated. */
export const UNSEEN_STEPS = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30];
export const LAG_LEFT = [1, 0.982, 0.979, 0.268, 0.116, 0.089, 0.077, 0.068, 0.006, 0.003];
export const QUIET = [1, 0.256, 0.175, 0.065, 0.052, 0.03, 0.02, 0.014, 0.003, 0.001];

export interface Signals {
  ageDays: number;
  /** Days since a source last confirmed it live, when one looks at it again. */
  unseenDays?: number;
  reposts?: number;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** The share of postings still open at this age, 0 to 1. */
export function survival(ageDays: number, reposted = false): number {
  return sigmoid(B0 + B1 * Math.log1p(Math.max(0, ageDays)) + (reposted ? B_REPOSTED : 0));
}

/** A measured curve's value u days after the last sighting. */
function at(curve: number[], u: number): number {
  const i = UNSEEN_STEPS.findIndex((s) => s > u);
  if (i === -1) return curve[curve.length - 1];
  const [u0, u1] = [UNSEEN_STEPS[i - 1], UNSEEN_STEPS[i]];
  return curve[i - 1] + ((curve[i] - curve[i - 1]) * (u - u0)) / (u1 - u0);
}

/** The chance, 0 to 100, that the posting is still open. */
export function openOdds(s: Signals): number {
  const reposted = (s.reposts ?? 0) > 1;
  const now = survival(s.ageDays, reposted);
  if (s.unseenDays === undefined) return Math.round(now * 100);
  const u = Math.max(0, s.unseenDays);
  const c = Math.min(1, now / survival(Math.max(0, s.ageDays - u), reposted));
  const open = c * at(QUIET, u);
  const closed = (1 - c) * at(LAG_LEFT, u);
  return Math.round((open / (open + closed)) * 100);
}
