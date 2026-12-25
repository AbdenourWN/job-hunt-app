import { describe, expect, it } from "vitest";
import { Cv } from "@/profile/cv";
import { describePath, EMPTY_CV, fromForm, issuesForForm, looseForm, toForm } from "@/profile/cv-form";

// A made-up person: no real data in tests.
const cv: Cv = {
  name: "Test Person",
  headline: "Software Engineer",
  contact: { location: "Testville", phone: "+00 000", email: "test@example.com", links: [{ label: "GitHub", url: "https://github.com/test" }] },
  summaries: { backend: "Backend engineer.", ai: "AI engineer." },
  skills: [{ label: "Languages", items: ["Python", "TypeScript"] }],
  experience: [{ id: "acme", role: "Intern", company: "Acme", place: null, dates: "2025", show: 1, lines: ["Built an API.", "Wrote tests."] }],
  projects: [{ id: "site", name: "Website", links: [], show: 1, lines: ["Made a website."] }],
  education: [{ degree: "BSc", school: "Test University", dates: "2021 – 2025" }],
  languages: ["English (Fluent)"],
  softSkills: ["Teamwork"],
};

describe("the CV form", () => {
  it("gives back the same CV when nothing was changed", () => {
    expect(fromForm(toForm(cv))).toEqual(cv);
  });

  it("makes ids for new jobs and projects, drops blank lines and links, and turns an empty place into none", () => {
    const form = toForm(cv);
    form.experience.push({ id: "", role: "Dev", company: "Acme", place: " ", dates: "2026", show: 1, lines: ["Shipped it.", "  "] });
    form.projects.push({ id: "", name: "Globex Tool", links: [{ label: "", url: "" }], show: 1, lines: ["Wrote it."] });
    const out = Cv.parse(fromForm(form));
    expect(out.experience[1]).toMatchObject({ id: "acme-2", place: null, lines: ["Shipped it."] });
    expect(out.projects[1]).toMatchObject({ id: "globex-tool", links: [] });
  });

  it("leaves out an empty sign-as name", () => {
    expect(fromForm({ ...toForm(cv), signAs: "  " })).not.toHaveProperty("signAs");
    expect(fromForm({ ...toForm(cv), signAs: "Test" })).toHaveProperty("signAs", "Test");
  });

  it("points a summary's problem at its row", () => {
    const form = { ...toForm(cv), summaries: [{ id: "backend", text: "Backend engineer." }, { id: "Data Science", text: " " }] };
    const result = Cv.safeParse(fromForm(form));
    expect(result.success).toBe(false);
    const issues = result.success ? [] : result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    expect(issuesForForm(issues, form).map((i) => i.path)).toContain("summaries.1.text");
  });

  it("opens a broken file with what could be read", () => {
    const form = looseForm({ name: "Test Person", experience: [{ role: "Intern", lines: ["Built it.", 3] }], skills: "not a list" });
    expect(form).toMatchObject({ name: "Test Person", skills: [], summaries: EMPTY_CV.summaries });
    expect(form.experience[0]).toMatchObject({ role: "Intern", company: "", show: 1, lines: ["Built it.", "3"] });
    expect(looseForm(null)).toEqual(EMPTY_CV);
  });

  it("names a field in words", () => {
    expect(describePath("experience.1.show")).toBe("Job 2 · Lines on the CV");
    expect(describePath("contact.links.0.url")).toBe("Contact · Link 1 · Address");
    expect(describePath("projects.0.lines.2")).toBe("Project 1 · Line 3");
  });
});
