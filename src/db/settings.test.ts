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
});
