import { describe, expect, it } from "vitest";
import { applyMigrations, openDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { isLimitMessage, limitResetAt, nextMidnight, startOfDay, usedTodayUsd } from "./limits";

// 1 November 2026, 12:00 UTC, which is 13:00 in Lagos.
const noon = Date.UTC(2026, 10, 1, 12, 0);

describe("the usage limit", () => {
  it("is spotted in Claude Code's messages", () => {
    expect(isLimitMessage("You've hit your session limit · resets 8:30pm (Africa/Lagos)")).toBe(true);
    expect(isLimitMessage("Claude AI usage limit reached|1793548800")).toBe(true);
    expect(isLimitMessage("API Error: 429 rate_limit_error")).toBe(true);
    expect(isLimitMessage("Error: not logged in")).toBe(false);
  });

  it("resets at the time the message gives, in its time zone", () => {
    expect(limitResetAt("You've hit your session limit · resets 8:30pm (Africa/Lagos)", noon)).toEqual(new Date(Date.UTC(2026, 10, 1, 19, 30)));
    // 9am Lagos is already past: tomorrow.
    expect(limitResetAt("resets 9am (Africa/Lagos)", noon)).toEqual(new Date(Date.UTC(2026, 10, 2, 8, 0)));
    expect(limitResetAt("You've hit your weekly limit · resets Nov 3, 9am (UTC)", noon)).toEqual(new Date(Date.UTC(2026, 10, 3, 9, 0)));
    expect(limitResetAt("resets 12am (UTC)", noon)).toEqual(new Date(Date.UTC(2026, 10, 2, 0, 0)));
    expect(limitResetAt("Claude AI usage limit reached|1793548800", noon)).toEqual(new Date(1793548800 * 1000));
    expect(limitResetAt("You've hit your limit", noon)).toBeNull();
  });
});

describe("the daily cap", () => {
  it("counts only today's requests", () => {
    const db = openDb(":memory:");
    applyMigrations(db);
    const now = new Date(2026, 10, 1, 15, 0);
    const call = (at: Date, costUsd: number) =>
      db.insert(claudeCalls).values({ purpose: "fit", model: "haiku", startedAt: at.toISOString(), durationMs: 1, costUsd, ok: true }).run();
    call(new Date(2026, 9, 31, 23, 50), 1);
    call(new Date(2026, 10, 1, 9, 0), 0.25);
    call(new Date(2026, 10, 1, 14, 0), 0.5);

    expect(usedTodayUsd(db, now)).toBeCloseTo(0.75);
    expect(startOfDay(now)).toEqual(new Date(2026, 10, 1));
    expect(nextMidnight(now)).toEqual(new Date(2026, 10, 2));
  });
});
