/**
 * What the worker queues by itself when it is due, for the automatic tasks you switched on in Settings: a collect
 * every `collectEveryHours`, a Gmail check every `gmailEveryHours` and a freshness check every FRESHNESS_EVERY_HOURS,
 * day and night, while the app runs. After time away each one runs as soon as the worker starts.
 * All are off by default. A collect or a check you press yourself counts as the last one.
 */
import type { AppDb } from "@/db/client";
import { activeRun, lastEnded, queueRun } from "@/db/runs";
import { autoOn, DEFAULTS, getSetting } from "@/db/settings";

/** True when the last run of this kind ended at least `hours` ago, or there never was one, and none is waiting. */
function due(db: AppDb, kind: string, hours: number, at: Date): boolean {
  if (!hours || activeRun(db, kind)) return false;
  const last = lastEnded(db, kind)?.finishedAt;
  return !last || at.getTime() - new Date(last).getTime() >= hours * 3_600_000;
}

/** Hours between two runs: an old 0 ("never") from before the switches counts as the default, since the switch now says never. */
const every = (db: AppDb, key: "collectEveryHours" | "gmailEveryHours") => getSetting(db, key) || DEFAULTS[key];

/** Queues a Gmail check when one is due. Returns the run's id, or null when none is. */
export function queueGmailCheck(db: AppDb, at = new Date()): number | null {
  if (!autoOn(db, "mail")) return null;
  const link = getSetting(db, "gmail");
  // An ended connection waits for Reconnect: the check that found it out already told you.
  if (!link || link.expired || !due(db, "mail", every(db, "gmailEveryHours"), at)) return null;
  return queueRun(db, "mail", { auto: true });
}

/** Queues a collect when one is due. The free checks follow it as they do any collect, and the fit check and drafts when they are on. */
export function queueCollect(db: AppDb, at = new Date()): number | null {
  if (!autoOn(db, "collect")) return null;
  return due(db, "collect", every(db, "collectEveryHours"), at) ? queueRun(db, "collect", { auto: true }) : null;
}

/** Hours between two freshness checks: the jobs that closed or expired leave the Inbox once a day. */
export const FRESHNESS_EVERY_HOURS = 24;

/** Queues a freshness check when one is due. */
export function queueFreshness(db: AppDb, at = new Date()): number | null {
  if (!autoOn(db, "freshness")) return null;
  return due(db, "freshness", FRESHNESS_EVERY_HOURS, at) ? queueRun(db, "freshness", { auto: true }) : null;
}

/** Everything that is due. The worker calls this every turn. */
export function queueDue(db: AppDb, at = new Date()) {
  queueCollect(db, at);
  queueGmailCheck(db, at);
  queueFreshness(db, at);
}
