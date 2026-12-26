/**
 * What the worker queues by itself when it is due, for the automatic tasks you switched on in Settings: a collect
 * every `collectEveryHours`, a Gmail check every `gmailEveryHours` and a freshness check every FRESHNESS_EVERY_HOURS,
 * day and night, while the app runs. After time away each one runs as soon as the worker starts.
 * All are off by default. A collect or a check you press yourself counts as the last one. Backups are apart: they are
 * on until you switch them off in Settings, Your data.
 */
import { defaultBackupFolder } from "@/data/backup";
import type { AppDb } from "@/db/client";
import { activeRun, lastEnded, queueRun } from "@/db/runs";
import { autoOn, DEFAULTS, getSetting, type BackupEvery } from "@/db/settings";
import { setupState } from "@/setup/state";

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

/** Days between two backups. */
const BACKUP_DAYS: Record<Exclude<BackupEvery, "off">, number> = { day: 1, week: 7, "2weeks": 14, month: 30 };
const dayNumber = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);

/**
 * Queues a backup when one is due, counting days on your calendar, so a daily one runs the first time the app is open
 * each day. A new folder gets its first backup at once. One that failed is tried again an hour later.
 */
export function queueBackup(db: AppDb, at = new Date()): number | null {
  const { every: often, folder } = getSetting(db, "backup");
  // Before setup is finished there is nothing to lose yet.
  if (often === "off" || !setupState(db).finishedAt || activeRun(db, "backup")) return null;
  const last = getSetting(db, "lastBackup");
  if (last && last.folder === (folder ?? defaultBackupFolder()) && dayNumber(at) - dayNumber(new Date(last.at)) < BACKUP_DAYS[often]) return null;
  const tried = lastEnded(db, "backup");
  if (tried && tried.status !== "done" && at.getTime() - new Date(tried.finishedAt!).getTime() < 3_600_000) return null;
  return queueRun(db, "backup", { auto: true });
}

/** Everything that is due. The worker calls this every turn. */
export function queueDue(db: AppDb, at = new Date()) {
  queueCollect(db, at);
  queueGmailCheck(db, at);
  queueFreshness(db, at);
  queueBackup(db, at);
}
