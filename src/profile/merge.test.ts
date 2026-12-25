import { describe, expect, it } from "vitest";
import { EMPTY_CV, type CvForm } from "./cv-form";
import { defaultPicks, defaultProfilePicks, detailedPicks, mergeCv, mergeProfile, samePart, type CvPart, type Pick } from "./merge";

// Made-up people: no real data in tests.
const mine: CvForm = {
  ...structuredClone(EMPTY_CV),
  name: "Test Person",
  headline: "Backend Engineer",
  summaries: [{ id: "backend", text: "Backend engineer." }],
  skills: [{ label: "Languages", items: ["Python"] }],
  experience: [{ id: "acme", role: "Intern", company: "Acme", place: "", dates: "2025", show: 1, lines: ["Built an API."] }],
};
const draft: CvForm = {
  ...structuredClone(EMPTY_CV),
  name: "Test Person",
  headline: "Software Engineer",
  contact: { location: "Testville", phone: "", email: "test@example.com", links: [] },
  summaries: [{ id: "data", text: "Data engineer." }],
  skills: [{ label: "languages", items: ["Python", "Go"] }, { label: "Cloud", items: ["AWS"] }],
  experience: [
    { id: "", role: "Intern", company: "ACME", place: "", dates: "2025", show: 1, lines: ["Built an API."] },
    { id: "", role: "Developer", company: "Globex", place: "", dates: "2026", show: 2, lines: ["Shipped a tool.", "Wrote docs."] },
  ],
  languages: ["English (Fluent)"],
};
const picks = (over: Partial<Record<CvPart, Pick>>) => ({ ...defaultPicks(mine, draft), ...over });

describe("taking an imported resume into your detailed one", () => {
  it("uses its lists for a first one, and adds to one you have", () => {
    expect(detailedPicks(false, draft)).toMatchObject({ experience: "use", skills: "use", contact: "keep", education: "keep" });
    expect(detailedPicks(true, draft)).toMatchObject({ experience: "add", skills: "add", projects: "keep" });
  });

  it("adds an entry's new lines as well as new entries", () => {
    const long: CvForm = { ...draft, experience: [{ ...draft.experience[0], lines: ["**Built** an API.", "Wrote its tests."] }, draft.experience[1]] };
    const out = mergeCv(mine, long, detailedPicks(true, long), true);
    expect(out.experience.map((e) => e.lines)).toEqual([["Built an API.", "Wrote its tests."], ["Shipped a tool.", "Wrote docs."]]);
    // Into your CV, a job you already have stays as it is.
    expect(mergeCv(mine, long, picks({ experience: "add" })).experience[0].lines).toEqual(["Built an API."]);
  });
});

describe("what is the same in both", () => {
  it("compares the words, not ids, bold marks or how many lines show", () => {
    const again: CvForm = { ...mine, experience: [{ ...mine.experience[0], id: "", show: 4, lines: ["Built an **API**."] }] };
    expect(samePart(mine, again, "experience")).toBe(true);
    expect(samePart(mine, draft, "experience")).toBe(false);
    expect(samePart(mine, draft, "header")).toBe(false);
  });
});

describe("taking parts of an imported resume", () => {
  it("starts with the draft's parts only where yours are empty", () => {
    const p = defaultPicks(mine, draft);
    expect(p).toMatchObject({ header: "keep", contact: "use", summaries: "keep", experience: "keep", languages: "use", projects: "keep" });
  });

  it("keeps, replaces or adds per part", () => {
    const out = mergeCv(mine, draft, picks({ header: "use", experience: "add", skills: "add", summaries: "add" }));
    expect(out.headline).toBe("Software Engineer");
    expect(out.contact.email).toBe("test@example.com");
    expect(out.experience.map((e) => e.company)).toEqual(["Acme", "Globex"]);
    expect(out.experience[0].id).toBe("acme");
    expect(out.skills).toEqual([{ label: "Languages", items: ["Python", "Go"] }, { label: "Cloud", items: ["AWS"] }]);
    expect(out.summaries.map((s) => s.id)).toEqual(["backend", "data"]);
    expect(mine.skills[0].items).toEqual(["Python"]);
  });

  it("replaces a list when you use the draft's", () => {
    expect(mergeCv(mine, draft, picks({ experience: "use" })).experience.map((e) => e.company)).toEqual(["ACME", "Globex"]);
  });

  it("fills empty profile sections from the draft and keeps yours", () => {
    const me = { intro: "Test Person.", sections: [{ title: "Languages", body: "English" }, { title: "Deal-breakers", body: "" }] };
    const theirs = { intro: "Test Person, engineer.", sections: [{ title: "languages", body: "English, Dutch" }, { title: "Deal-breakers", body: "No nights." }, { title: "Skills", body: "Python" }] };
    const p = defaultProfilePicks(me, theirs);
    expect(p).toEqual({ intro: "keep", Languages: "keep", "Deal-breakers": "use", Skills: "use" });
    const out = mergeProfile(me, theirs, p);
    expect(out).toEqual({ intro: "Test Person.", sections: [{ title: "Languages", body: "English" }, { title: "Deal-breakers", body: "No nights." }, { title: "Skills", body: "Python" }] });
  });
});
