import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCv, loadProfile, ProfileError } from "./load";

// A made-up person: no real data in tests.
const cv = {
  name: "Test Person",
  headline: "Software Engineer",
  contact: { location: "Testville", phone: "+00 000", email: "test@example.com", links: [{ label: "GitHub", url: "https://github.com/test" }] },
  summaries: { backend: "Backend engineer who builds **APIs**." },
  skills: [{ label: "Languages", items: ["Python", "TypeScript"] }],
  experience: [{ id: "acme", role: "Intern", company: "Acme", place: null, dates: "2025", show: 1, lines: ["Built an API.", "Wrote tests."] }],
  projects: [{ id: "site", name: "Website", links: [], show: 1, lines: ["Made a website."] }],
  education: [{ degree: "BSc", school: "Test University", dates: "2021 – 2025" }],
  languages: ["English (Fluent)"],
  softSkills: ["Teamwork"],
};

let dir: string;
const write = (file: string, text: string) => writeFileSync(path.join(dir, file), text, "utf8");

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-private-"));
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("your files", () => {
  it("load when they are valid", () => {
    write("profile.md", "# Candidate profile\nTest Person, software engineer.\n");
    write("cv.json", JSON.stringify(cv));

    expect(loadProfile()).toBe("# Candidate profile\nTest Person, software engineer.");
    expect(loadCv()).toEqual(cv);
  });

  it("say which file is missing, empty or not JSON", () => {
    expect(() => loadProfile()).toThrow(ProfileError);
    expect(() => loadProfile()).toThrow("private/profile.md is missing");
    write("profile.md", "  \n");
    expect(() => loadProfile()).toThrow("private/profile.md is empty");
    write("cv.json", "{ name: ");
    expect(() => loadCv()).toThrow("private/cv.json is not valid JSON");
  });

  it("say where the CV lines have a problem", () => {
    const broken = structuredClone(cv);
    broken.experience[0].lines[1] = "";
    broken.experience[0].show = 3;
    broken.projects[0].id = "acme";
    write("cv.json", JSON.stringify(broken));

    const message = (() => {
      try {
        loadCv();
      } catch (err) {
        return (err as Error).message;
      }
    })();
    expect(message).toContain("experience[0].lines[1]");
    expect(message).toContain("shows more lines than it has");
    expect(message).toContain('the id "acme" is used twice');
  });

  it("refuse fields the app doesn't know, so a typo can't go unnoticed", () => {
    write("cv.json", JSON.stringify({ ...cv, headlin: "typo" }));
    expect(() => loadCv()).toThrow(/headlin/);
  });
});
