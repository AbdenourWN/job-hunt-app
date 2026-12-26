import { describe, expect, it } from "vitest";
import { testCv } from "@/draft/fakes";
import { EMPTY_CV, toForm } from "./cv-form";
import { differs, forSetup, pickProfile, pickRow, problemText, reviewIssues, rowLines, rowNeeds, rowOf, type Side } from "./review";

const cv = toForm(testCv());
const side = (change: Partial<Side> = {}): Side => ({ cv, profile: { intro: "Test Person.", sections: [] }, background: "a nurse", ...change });
const empty = side({ cv: EMPTY_CV, profile: { intro: "", sections: [] }, background: "" });

describe("checking a resume before it's saved", () => {
  it("finds what's still needed, in words, and on which row", () => {
    expect(reviewIssues(cv, "a nurse", side().profile)).toEqual([]);
    const issues = reviewIssues({ ...cv, contact: { ...cv.contact, phone: "", email: "x" }, skills: [] }, "", empty.profile);
    expect(rowNeeds("person", issues)).toBe("Add your phone. Your email must be a full email address.");
    expect(rowNeeds("skills", issues)).toBe("Add your skills.");
    expect(rowNeeds("background", issues)).toBe("Say your experience in one line.");
    expect(rowNeeds("education", issues)).toBe("");
    expect(issues.map((i) => rowOf(i.path))).toEqual(["person", "person", "skills", "background", "profile"]);
    // Blank pages: every line says what to do, and none of them talks about paths or rules.
    const blank = forSetup({ mine: { ...empty, profile: { intro: "", sections: [{ title: "Languages", body: "" }, { title: "Deal-breakers", body: "No nights" }] } } }, true).mine;
    expect(blank.profile.sections).toEqual([{ title: "Deal-breakers", body: "No nights" }]);
    const todo = reviewIssues(blank.cv, "", empty.profile);
    expect(rowNeeds("person", todo)).toBe("Add your name, your headline, where you live, your phone and your email.");
    expect(todo.map(problemText).slice(4)).toEqual(["Add your email.", "Write a summary for the top of your CV.", "Add your skills.", "Say your experience in one line.", "Write a line or two about who you are."]);
    expect(forSetup({ mine: side() }, true).mine.cv.skills).toEqual(cv.skills);
    expect(problemText({ path: "experience.0.lines", message: "needs at least one line" })).toBe("Job 1 needs at least one line.");
  });

  it("asks you to pick only where both sides say something different", () => {
    expect(differs("experience", side(), side())).toBe(false);
    expect(differs("experience", empty, side())).toBe(false);
    expect(differs("experience", side(), side({ cv: { ...cv, experience: [{ ...cv.experience[0], role: "Another role" }] } }))).toBe(true);
    expect(differs("background", side(), side({ background: "a doctor" }))).toBe(true);
    expect(differs("background", side(), side({ background: "" }))).toBe(false);
  });

  it("never loses what only one side has, whatever you pick", () => {
    expect(pickRow("skills", side(), empty, "use", false).cvPatch?.skills).toEqual(cv.skills);
    expect(pickRow("skills", empty, side(), "keep", false).cvPatch?.skills).toEqual(cv.skills);
    const mine = { intro: "Mine.", sections: [{ title: "Skills", body: "Mine" }, { title: "Languages", body: "" }] };
    const theirs = { intro: "Theirs.", sections: [{ title: "skills", body: "Theirs" }, { title: "Languages", body: "Dutch" }, { title: "Hobbies", body: "Chess" }] };
    expect(pickProfile(mine, theirs, "keep")).toEqual({ intro: "Mine.", sections: [{ title: "Skills", body: "Mine" }, { title: "Languages", body: "Dutch" }, { title: "Hobbies", body: "Chess" }] });
    expect(pickProfile(mine, theirs, "use").sections[0]).toEqual({ title: "Skills", body: "Theirs" });
  });

  it("says what each row holds in a few words", () => {
    expect(rowLines("person", cv, "", empty.profile)[1]).toContain(cv.contact.email);
    expect(rowLines("projects", EMPTY_CV, "", empty.profile)).toEqual([]);
  });
});
