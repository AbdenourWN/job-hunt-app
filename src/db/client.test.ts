import { describe, expect, it } from "vitest";
import { patiently } from "./client";

const says = (code: string) => Object.assign(new Error("disk I/O error"), { code });

describe("opening a file the system holds for a moment", () => {
  it("tries again until it opens", () => {
    let tries = 0;
    const opened = patiently(() => {
      if (++tries < 3) throw says("SQLITE_IOERR_TRUNCATE");
      return "open";
    });
    expect([opened, tries]).toEqual(["open", 3]);
  });

  it("gives up in the end, and at once when the trouble is another one", () => {
    expect(() => patiently(() => { throw says("SQLITE_IOERR_TRUNCATE"); }, 250)).toThrow("disk I/O error");
    let tries = 0;
    expect(() => patiently(() => { tries++; throw says("SQLITE_CORRUPT"); })).toThrow("disk I/O error");
    expect(tries).toBe(1);
  });
});
