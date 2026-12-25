/** Your Claude usage limit (as Claude Code reports it) and the app's own daily cap. */
import { gte, sum } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";

// Claude Code says "You've hit your session limit · resets 8:30pm (Africa/Lagos)";
// older versions said "Claude AI usage limit reached|1761400000".
const LIMIT = /\b(usage|session|weekly) limit\b|limit reached|hit your (\w+ )?limit|rate.?limit/i;

/** True when Claude refused because a usage limit (or a rate limit it gave up waiting on) was hit. */
export const isLimitMessage = (text: string) => LIMIT.test(text);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const RESETS = /resets\s+(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([^)]+)\))?/i;

function knownZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/** How far `zone`'s clocks are ahead of UTC at the moment `at`, in ms. */
function zoneOffset(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/**
 * When the limit resets, if the message says: a Unix time after a bar ("…limit reached|1761400000"),
 * or a time in a time zone ("resets 8:30pm (Africa/Lagos)", "resets Nov 3, 9am (Africa/Lagos)").
 * A time already past today means tomorrow. Null when the message gives no time.
 */
export function limitResetAt(message: string, now = Date.now()): Date | null {
  const epoch = /\|(\d{10})\b/.exec(message);
  if (epoch) return new Date(Number(epoch[1]) * 1000);
  const m = RESETS.exec(message);
  if (!m) return null;
  const [, monthName, day, hours, minutes, ampm, zoneName] = m;
  const zone = knownZone(zoneName) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hour = (Number(hours) % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0);
  const offset = zoneOffset(now, zone);
  // The zone's date right now, read with the UTC getters.
  const there = new Date(now + offset);
  const month = monthName ? MONTHS.indexOf(monthName.toLowerCase()) : there.getUTCMonth();
  if (month < 0) return null;
  const date = monthName ? Number(day) : there.getUTCDate();
  const at = (year: number) => Date.UTC(year, month, date, hour, Number(minutes ?? 0)) - offset;
  let reset = at(there.getUTCFullYear());
  if (reset <= now) reset = monthName ? at(there.getUTCFullYear() + 1) : reset + 86_400_000;
  return new Date(reset);
}

/** The local midnight that starts `now`'s day. */
export function startOfDay(now = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** The next local midnight, when the daily cap starts again. */
export function nextMidnight(now = new Date()): Date {
  const d = startOfDay(now);
  d.setDate(d.getDate() + 1);
  return d;
}

/** Today's Claude usage so far, in dollars at API prices. */
export function usedTodayUsd(db: AppDb, now = new Date()): number {
  const row = db
    .select({ total: sum(claudeCalls.costUsd) })
    .from(claudeCalls)
    .where(gte(claudeCalls.startedAt, startOfDay(now).toISOString()))
    .get();
  return Number(row?.total ?? 0);
}
