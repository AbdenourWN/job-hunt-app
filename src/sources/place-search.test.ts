import { describe, expect, it } from "vitest";
import { placeOptions } from "./place-search";

const labels = (typed: string, have: Parameters<typeof placeOptions>[1] = []) => placeOptions(typed, have).map((o) => o.label);

describe("finding a place while you type", () => {
  it("offers countries and known cities, in any spelling of a country", () => {
    expect(labels("port")).toEqual(["Portugal", "Porto, Portugal"]);
    expect(labels("nederland")).toContain("Netherlands");
    expect(labels("king")).toEqual(["United Kingdom"]);
  });
  it("takes any other city with its country", () => {
    expect(placeOptions("Ghent, Belgium", [])[0].places).toEqual([{ kind: "city", name: "Ghent", country: "be" }]);
    expect(labels("Ghent")).toEqual([]);
  });
  it("leaves out what you have, and adds the rest of Europe at once", () => {
    expect(labels("portugal", [{ kind: "country", code: "pt" }])).toEqual([]);
    const europe = placeOptions("europe", [{ kind: "country", code: "pt" }])[0];
    expect(europe.places).toHaveLength(31);
  });
});
