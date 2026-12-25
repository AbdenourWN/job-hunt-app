/** A made-up candidate and places for the tests. */
import { EUROPE, type Places } from "@/lib/places";
import type { Candidate } from "./words";

export const testCandidate: Candidate = {
  field: "software development",
  titles: [],
  levels: ["junior"],
  categories: [],
  background: "a recent graduate with one internship",
  sponsor: "yes",
  home: "ma",
  languages: [
    { name: "English", level: "work" },
    { name: "Arabic", level: "work" },
    { name: "French", level: "some" },
  ],
};

export const testPlaces: Places = { countries: new Set([...EUROPE, "qa", "ae"]), cities: new Map([["ca", ["vancouver"]]]), remote: true, home: "ma" };
