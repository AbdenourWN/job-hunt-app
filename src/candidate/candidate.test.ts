import { describe, expect, it } from "vitest";
import { textChecks, titleChecks, unspokenPostings, type CheckInput } from "@/checks/rules";
import { shortlistSystem } from "@/companies/prompt";
import { findSystem } from "@/companies/find-prompt";
import { opinionsSystem } from "@/companies/opinions";
import { peopleSystem } from "@/companies/people-prompt";
import { researchSystem } from "@/companies/research-prompt";
import { companyMessageSystem } from "@/contacts/company-message";
import { messageSystem } from "@/contacts/message";
import { contactSystem } from "@/contacts/prompt";
import { fillSystem } from "@/apply/prompt";
import { draftSystem } from "@/draft/prompt";
import { testCv } from "@/draft/fakes";
import { fitSystem } from "@/fit/prompt";
import { testCandidate } from "./fakes";
import { isTech, roleMatcher, seeker, type Candidate } from "./words";

const nurse: Candidate = {
  field: "hospital nursing", titles: ["Staff Nurse", "Registered Nurse"], levels: ["senior"], categories: ["healthcare"],
  background: "a nurse with eight years on surgical wards", sponsor: "no", home: "de",
  languages: [{ name: "German", level: "work" }, { name: "English", level: "some" }],
};
const job = (over: Partial<CheckInput> = {}): CheckInput => ({ title: "Staff Nurse", location: "Berlin", countries: ["de"], workMode: "onsite", seniority: null, description: null, details: {}, ...over });
const title = (t: string, c: Candidate) => titleChecks(job({ title: t }), c).map((r) => r.label);
const text = (description: string, c: Candidate) => textChecks(job({ description }), c).map((r) => `${r.effect}: ${r.label}`);

describe("the free checks for another field, level and language", () => {
  it("keep the levels you picked, and don't read your own titles as a rank", () => {
    expect(title("Senior Staff Nurse", nurse)).toEqual([]);
    expect(title("Head of Nursing", nurse)).toEqual([]);
    expect(title("Trainee Nurse", nurse)).toEqual(["Entry-level title"]);
    const junior: Candidate = { ...nurse, levels: ["junior"] };
    expect(title("Staff Nurse", junior)).toEqual([]);
    expect(title("Senior Staff Nurse", junior)).toEqual(["Senior title"]);
    const account: Candidate = { ...nurse, titles: ["Account Manager"], levels: ["middle"] };
    expect(title("Account Manager, Retail", account)).toEqual([]);
    expect(title("Account Management Director", account)).toEqual(["Senior title"]);
  });

  it("keep internships when you want one, and everything when you picked no level", () => {
    expect(title("Marketing Intern", { ...nurse, levels: ["intern"] })).toEqual([]);
    expect(title("Marketing Intern", nurse)).toEqual(["Internship"]);
    expect(title("Chief Nurse Intern", { ...nurse, levels: [] })).toEqual([]);
  });

  it("follow your languages", () => {
    expect(text("Fluent German is required.", nurse)).toEqual([]);
    expect(text("Fluent Dutch is required.", nurse)).toEqual(["drop: Requires Dutch"]);
    expect(text("Fluent German or Dutch is required.", nurse)).toEqual([]);
    expect(text("Fluent English is required.", nurse)).toEqual(["flag: English at a professional level"]);
    expect(text("Fluent English is required.", { ...nurse, languages: [{ name: "German", level: "work" }] })).toEqual(["drop: Requires English"]);
    expect(textChecks(job({ details: { postingLanguage: "de" } }), nurse)).toEqual([]);
    expect(textChecks(job({ details: { postingLanguage: "fr" } }), nurse)).toMatchObject([{ effect: "drop", label: "Posting written in French" }]);
    expect(unspokenPostings(nurse)).not.toContain("de");
    expect(unspokenPostings(testCandidate)).not.toEqual(expect.arrayContaining(["en"]));
    expect(unspokenPostings(testCandidate)).toContain("de");
  });

  it("follow whether you need a visa", () => {
    const line = "We are unable to sponsor visas.";
    expect(text(line, nurse)).toEqual([]);
    expect(text(line, { ...nurse, sponsor: "some" })).toEqual(["flag: Won't sponsor a visa"]);
    expect(text(line, { ...nurse, sponsor: "yes" })).toEqual(["drop: Won't sponsor a visa"]);
    expect(text("Security clearance is required.", nurse)).toEqual(["flag: Security clearance"]);
  });
});

describe("the words for the prompts", () => {
  it("tell software from other fields", () => {
    expect(isTech(testCandidate)).toBe(true);
    expect(isTech(nurse)).toBe(false);
    expect(isTech({ ...nurse, field: "business development", titles: ["Business Developer"], categories: ["sales"] })).toBe(false);
  });

  it("find roles in your field by title", () => {
    const mine = roleMatcher(nurse);
    expect(mine("Nurse Practitioner, ICU")).toBe(true);
    expect(mine("Backend Engineer")).toBe(false);
    expect(roleMatcher({ ...nurse, titles: ["Account Manager"] })("Office Manager")).toBe(false);
    expect(roleMatcher(testCandidate)("Backend Engineer")).toBe(true);
  });

  const cv = testCv();
  const prefs = { sizes: ["startup" as const], likes: "Children's hospitals", avoid: "" };
  const systems = (c: Candidate) => [
    fitSystem("P", c), draftSystem("P", cv, [], c), fillSystem("P", cv, [], c), messageSystem("P", cv, c), companyMessageSystem("P", cv, c),
    contactSystem(c), peopleSystem(c), opinionsSystem(c), researchSystem("P", c, prefs), shortlistSystem(c, prefs), draftSystem("P", cv, [], c, true),
    findSystem(c, prefs, false), findSystem(c, prefs, true),
  ];

  it("leave no trace of software, graduates or one person in another field's prompts", () => {
    for (const s of systems(nurse)) {
      // The test CV itself is a developer's: only the instructions count.
      const instructions = s.split("\nCandidate profile:")[0];
      expect(instructions).not.toMatch(/\b(software|developers?|engineers?|recent graduate|two internships|FastAPI)\b/i);
      expect(instructions).not.toMatch(/\b(he|his|him)\b/i);
      expect(instructions).not.toMatch(/undefined|\[object/);
    }
    expect(systems(nurse)[0]).toContain("a nurse with eight years on surgical wards, looking for senior roles");
    expect(seeker(nurse)).toBe("someone looking for senior roles in hospital nursing");
  });

  it("mention visas only when you may need one", () => {
    const visa = /if sponsorship isn't possible|"Visa" is the app's check/;
    expect(systems(nurse).filter((s) => visa.test(s))).toEqual([]);
    expect(systems({ ...nurse, sponsor: "yes" }).filter((s) => visa.test(s))).toHaveLength(2);
  });

  it("give a junior developer's scale and search words", () => {
    const [fit, , , , , contact] = systems(testCandidate);
    expect(fit).toContain("match a recent graduate with one internship.\n  90: a graduate, trainee, junior or entry-level role, or up to 2 years asked that may include internships. 70: about 2 years");
    expect(contact).toContain("a CTO, head of engineering or technical founder counts");
  });
});
