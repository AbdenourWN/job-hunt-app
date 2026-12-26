import { describe, expect, it } from "vitest";
import { applyMigrations, openDb } from "./client";
import { DEFAULTS, getSetting, setSetting } from "./settings";

describe("settings", () => {
  it("have their default until set, then keep the last value", () => {
    const db = openDb(":memory:");
    applyMigrations(db);

    expect(getSetting(db, "dailyCapUsd")).toBe(DEFAULTS.dailyCapUsd);
    setSetting(db, "dailyCapUsd", 3.5);
    expect(getSetting(db, "dailyCapUsd")).toBe(3.5);
    setSetting(db, "dailyCapUsd", 0);
    expect(getSetting(db, "dailyCapUsd")).toBe(0);
  });

  it("keep null as a value of its own, not as the default", () => {
    const db = openDb(":memory:");
    applyMigrations(db);
    // Disconnecting Gmail, on a connection that was there and on one that never was.
    setSetting(db, "gmail", { refreshToken: "r", email: "test@example.com", connectedAt: "2026-12-26" });
    setSetting(db, "gmail", null);
    setSetting(db, "mailSender", null);
    expect([getSetting(db, "gmail"), getSetting(db, "mailSender")]).toEqual([null, null]);
    expect(DEFAULTS.fitEffort).toBe("low");
    setSetting(db, "fitEffort", null);
    expect(getSetting(db, "fitEffort")).toBeNull();
  });
});
