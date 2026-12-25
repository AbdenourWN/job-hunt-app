import { describe, expect, it } from "vitest";
import { dateAdvice, dateStyle } from "./dates";

const job = (dates: string, company = "Acme") => ({ role: "Analyst", company, dates });

describe("your jobs' dates", () => {
  it("are told apart by how they are written", () => {
    expect(["Feb 2026", "Sept. 2026", "February 2026", "May 2026", "02/2026", "2026-02", "2026", "Present", "Summer"].map(dateStyle)).toEqual(["short", "short", "long", "month", "numeric", "numeric", "year", null, "other"]);
  });

  it("bring no advice when they all read the same way, one still going on included", () => {
    expect(dateAdvice([job("Feb 2025 – Present"), job("May 2024 - Jan 2025"), job("Mar 2023 to Apr 2024"), job("")])).toEqual([]);
    expect(dateAdvice([job("2025-01 – 2025-06"), job("2024-01 - 2024-05")])).toEqual([]);
  });

  it("bring advice for a job with no months, by its name", () => {
    expect(dateAdvice([job("Mar 2025 – Sep 2025"), job("2019 – 2020", "Globex"), job("2021-2022", "Initech")])).toEqual([
      'Analyst at Globex (2019 – 2020) has no months: write them like "Feb 2025 – Jun 2025", so its length can be counted.',
      'Analyst at Initech (2021-2022) has no months: write them like "Feb 2025 – Jun 2025", so its length can be counted.',
    ]);
  });

  it("bring advice when they are written in several ways, or in none that can be read", () => {
    expect(dateAdvice([job("Jan 2025 – Jun 2025"), job("2024-01 – 2024-05")])).toEqual(['Your dates are written in more than one way. Pick one for every job, like "Feb 2025 – Jun 2025".']);
    expect(dateAdvice([job("Summer 2024"), job("last year", "Globex")])).toEqual(["Analyst at Globex (last year) isn't written as a month and a year, like \"Feb 2025 – Jun 2025\"."]);
  });
});
