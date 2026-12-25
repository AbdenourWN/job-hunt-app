import { describe, expect, it } from "vitest";
import { FinderChanged, interpret } from "./finder";

describe("reading Mailmeteor's result box", () => {
  it("reads a found address and its status, valid or not", () => {
    expect(interpret(["Dana Tester", "Dana.Tester@acme.com"], "Valid", false)).toEqual({ kind: "found", name: "Dana Tester", email: "dana.tester@acme.com", status: "valid" });
    expect(interpret(["Dana Tester", "dana.tester@acme.com"], " Risky ", false)).toMatchObject({ kind: "found", status: "risky" });
  });

  it("tells apart nothing yet, still searching, no address and an error", () => {
    expect(interpret([], null, false)).toEqual({ kind: "not searched" });
    expect(interpret(["Searching..."], null, true)).toEqual({ kind: "searching" });
    expect(interpret(["No results found"], null, false)).toEqual({ kind: "none" });
    expect(interpret(["Oops, it didn't work (600010)"], null, false)).toEqual({ kind: "error", headline: "Oops, it didn't work (600010)" });
  });

  it("refuses a box it doesn't know rather than guess", () => {
    expect(() => interpret(["Something new"], null, false)).toThrow(FinderChanged);
  });
});
