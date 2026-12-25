import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hasDetailedCv, loadCv, loadDetailedCv, loadProfile } from "./load";
import { MAX_DETAILED_CHARS, saveCvData, saveDetailedCv, saveProfileText } from "./save";
import { formatProfile, hintFor, parseProfile } from "./sections";

// A made-up person: no real data in tests.
const cv = {
  name: "Test Person",
  headline: "Software Engineer",
  contact: { location: "Testville", phone: "+00 000", email: "test@example.com", links: [] },
  summaries: { backend: "Backend engineer." },
  skills: [{ label: "Languages", items: ["Python"] }],
  experience: [{ id: "acme", role: "Intern", company: "Acme", place: null, dates: "2025", show: 1, lines: ["Built an API."] }],
  projects: [],
  education: [],
  languages: ["English (Fluent)"],
  softSkills: [],
};

let dir: string;
const history = () => (existsSync(path.join(dir, "history")) ? readdirSync(path.join(dir, "history")) : []);

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-save-"));
  process.env.JOB_HUNT_PRIVATE = dir;
});

afterEach(() => {
  delete process.env.JOB_HUNT_PRIVATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("saving your detailed resume", () => {
  const job = { ...cv.experience[0], lines: ["Built an API.", "Wrote its tests."] };
  it("needs your CV first, then takes your name and contact details from it and leaves it alone", () => {
    expect(saveDetailedCv({ ...cv, experience: [job] }).ok).toBe(false);
    expect(hasDetailedCv()).toBe(false);
    saveCvData(cv);
    expect(saveDetailedCv({ ...cv, name: "Someone Else", experience: [job] })).toEqual({ ok: true, changed: true });
    expect(loadDetailedCv()).toMatchObject({ name: "Test Person", experience: [{ show: 2, lines: job.lines }] });
    expect(loadCv().experience[0].lines).toHaveLength(1);
    // A new phone number on your CV is on every tailored CV too.
    saveCvData({ ...cv, contact: { ...cv.contact, phone: "+00 111" } });
    expect(loadDetailedCv().contact.phone).toBe("+00 111");
  });

  it("says what is wrong, and stops at a size every draft can send", () => {
    saveCvData(cv);
    expect(saveDetailedCv({ ...cv, experience: [{ ...job, role: "" }] })).toMatchObject({ ok: false, issues: [{ path: "experience.0.role" }] });
    expect(saveDetailedCv({ ...cv, experience: [{ ...job, lines: ["x".repeat(MAX_DETAILED_CHARS)] }] }).ok).toBe(false);
    expect(saveDetailedCv(null).ok).toBe(false);
  });
});

describe("saving your profile", () => {
  it("writes a profile the loader reads, and keeps the old one in history", () => {
    writeFileSync(path.join(dir, "profile.md"), "# Candidate profile\nOld text.\n");
    expect(saveProfileText("# Candidate profile\n\nTest Person, engineer.")).toEqual({ ok: true, changed: true });
    expect(loadProfile()).toBe("# Candidate profile\n\nTest Person, engineer.");
    expect(history()).toHaveLength(1);
    expect(readFileSync(path.join(dir, "history", history()[0]), "utf8")).toBe("# Candidate profile\nOld text.\n");
    expect(existsSync(path.join(dir, "profile.md.saving"))).toBe(false);
  });

  it("changes nothing when the text is the same", () => {
    saveProfileText("# Candidate profile\n\nSame.");
    expect(saveProfileText("# Candidate profile\n\nSame.")).toEqual({ ok: true, changed: false });
    expect(history()).toHaveLength(0);
  });

  it("refuses an empty or huge profile", () => {
    expect(saveProfileText("# Candidate profile\n")).toMatchObject({ ok: false });
    expect(saveProfileText(`# Candidate profile\n${"x".repeat(20_001)}`)).toMatchObject({ ok: false });
    expect(existsSync(path.join(dir, "profile.md"))).toBe(false);
  });

  it("splits into an intro and sections, and writes them back", () => {
    const doc = parseProfile("# Candidate profile\n\nTest Person.\n\n## Languages\n- English\n\n## Deal-breakers\n\nNo night shifts.\n");
    expect(doc).toEqual({ intro: "Test Person.", sections: [{ title: "Languages", body: "- English" }, { title: "Deal-breakers", body: "No night shifts." }] });
    expect(formatProfile(doc)).toBe("# Candidate profile\n\nTest Person.\n\n## Languages\n\n- English\n\n## Deal-breakers\n\nNo night shifts.\n");
    expect(formatProfile({ intro: "", sections: [{ title: " ", body: "" }, { title: "", body: "Loose text." }] })).toBe("# Candidate profile\n\n## Notes\n\nLoose text.\n");
  });

  it("knows what the usual sections are for", () => {
    expect(hintFor("Deal-breakers")).toMatch(/no for you/);
    expect(hintFor("Experience (internships only)")).toMatch(/jobs and internships/);
    expect(hintFor("Hobbies")).toBeUndefined();
  });
});

describe("saving your CV", () => {
  it("saves a valid CV the loader reads back", () => {
    expect(saveCvData(cv)).toEqual({ ok: true, changed: true });
    expect(loadCv()).toEqual(cv);
  });

  it("refuses a CV with problems, naming each field, and leaves the old file alone", () => {
    saveCvData(cv);
    const bad = { ...cv, headline: " ", experience: [{ ...cv.experience[0], show: 3 }] };
    const result = saveCvData(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => i.path)).toEqual(expect.arrayContaining(["headline", "experience.0.show"]));
    expect(loadCv()).toEqual(cv);
    expect(history()).toHaveLength(0);
  });
});
