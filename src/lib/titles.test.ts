import { describe, expect, it } from "vitest";
import { sameJobTitle, titleWords } from "./titles";

describe("reworded titles", () => {
  it("are the same job when the extra words are filler, a place, or a few more details", () => {
    // Pairs from real collects, the same job on two sites.
    expect(sameJobTitle("Junior Fullstack Engineer", "Junior Fullstack Engineer — AI EdTech Impact")).toBe(true);
    expect(sameJobTitle("Junior Java Developer — Flexible Hours, Growth", "Junior JAVA Developer")).toBe(true);
    expect(sameJobTitle("Junior Full Stack Developer – Abu Dhabi, UAE", "Junior Full-Stack Developer: Learn & Build Web Apps")).toBe(true);
    expect(sameJobTitle("Java Backend Developer - Junior to Mid | Hybrid Lisbon", "Java Backend Developer (Junior/Mid)")).toBe(true);
    expect(sameJobTitle("Junior SAP Engineer: Data & Maintenance Specialist", "Junior SAP Engineer – Data & Maintenance Mastery")).toBe(true);
    expect(sameJobTitle("Graduate Full Stack Developer-Hybrid, Mentored in Liverpool", "Graduate Full Stack Developer")).toBe(true);
  });

  it("are different jobs when the words that differ say what the job is", () => {
    expect(sameJobTitle("Junior Python Developer", "Junior Java Developer")).toBe(false);
    expect(sameJobTitle("Junior AI Fullstack Engineer (Python/Java + React)", "Junior Software AI Engineer")).toBe(false);
    expect(sameJobTitle("Développeur fullstack Python React GCP - Junior (H/F)", "Junior - Développeur Fullstack IA (H/F)")).toBe(false);
    expect(sameJobTitle("Backend Developer", "Frontend Developer")).toBe(false);
    expect(sameJobTitle("Developer", "Senior Developer")).toBe(false);
  });

  it("leave out filler and places", () => {
    expect([...titleWords("Junior Full-Stack Developer – Abu Dhabi, UAE (Hybrid)")]).toEqual(["junior", "fullstack", "developer"]);
  });
});
