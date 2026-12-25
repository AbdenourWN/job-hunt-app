import { describe, expect, it } from "vitest";
import { testCandidate } from "@/candidate/fakes";
import { cvTex, defaultChoice } from "./cv";
import { testCv } from "./fakes";
import { checkTitle, headlineFor } from "./headline";
import { letterTex } from "./letter";

const cv = testCv();
const check = (title: string, posted: string, over: { description?: string; keywords?: string[]; senior?: boolean } = {}) =>
  checkTitle(title, { title: posted, description: over.description ?? null, seniority: null }, over.keywords ?? [], cv, over.senior ? { ...testCandidate, levels: ["senior"] } : testCandidate);
const why = (r: ReturnType<typeof checkTitle>) => r.flags.map((f) => f.label);

describe("the line under your name", () => {
  it("puts the job's title in place of your headline's first part, and is your own without one", () => {
    expect(headlineFor(cv, "Backend Developer")).toBe("Backend Developer | Backend & Web");
    expect(headlineFor({ ...cv, headline: "Staff Nurse" }, "Registered Nurse")).toBe("Registered Nurse");
    expect(headlineFor(cv)).toBe("Software Engineer | Backend & Web");
  });

  it("shows on the CV and the letter alike, and your past titles stay as they are", () => {
    const tex = cvTex(cv, { ...defaultChoice(cv), title: "Backend Developer" });
    expect(tex).toContain("{\\large Backend Developer \\,\\textbar\\, Backend \\& Web}");
    expect(tex).toContain("Software Engineering Intern");
    const letter = { company: "Acme", role: "Backend Developer", greeting: "Dear Acme,", paragraphs: ["Hi."] };
    expect(letterTex(cv, letter, null, new Date(), headlineFor(cv, "Backend Developer"))).toContain("{\\large Backend Developer");
    expect(cvTex(cv, defaultChoice(cv))).toContain("{\\large Software Engineer");
  });
});

describe("a proposed title", () => {
  it("is used when its words are the posting's title's, however they are spelled together", () => {
    expect(check("Junior Backend Engineer", "Junior Back-End Engineer - Payments (m/f/d)")).toEqual({ title: "Junior Backend Engineer", flags: [] });
    expect(check("Software Engineer", "Graduate Programme 2027: Software Engineer").title).toBe("Software Engineer");
    expect(check("Ingénieur Logiciel", "Ingénieur logiciel (H/F)").title).toBe("Ingénieur Logiciel");
  });

  it("is used when the posting's text names it, though the job site's title doesn't", () => {
    expect(check("Associate Software Engineer", "Junior Engineer", { description: "We want an **Associate Software Engineer** to join us." }).title).toBe("Associate Software Engineer");
    expect(why(check("Associate Software Engineer", "Junior Engineer", { description: "An associate will help you. Our software engineer team is small." }))).toEqual(["Your own headline is used: the title proposed for this job isn't the posting's"]);
  });

  it("isn't used when it claims a level you aren't after, unless you are", () => {
    expect(why(check("Senior Backend Engineer", "Senior Backend Engineer"))).toEqual(["Your own headline is used: the job's title claims a level you aren't looking for"]);
    expect(check("Senior Backend Engineer", "Senior Backend Engineer", { senior: true }).title).toBe("Senior Backend Engineer");
  });

  it("isn't used when it names a technology your CV doesn't", () => {
    expect(why(check("Kotlin Engineer", "Kotlin Engineer", { keywords: ["Kotlin", "Python"] }))).toEqual(["Your own headline is used: the job's title names Kotlin, which your CV doesn't"]);
    expect(check("Python Engineer", "Python Engineer", { keywords: ["Kotlin", "Python"] }).title).toBe("Python Engineer");
    expect(why(check("C++ Engineer", "C# Engineer"))).toHaveLength(1);
  });

  it("isn't used when it's too long, and none at all leaves your headline without a flag", () => {
    const long = "Engineer ".repeat(9).trim();
    expect(why(check(long, long))).toEqual(["Your own headline is used: the title proposed for this job is too long"]);
    expect(check(" ", "Engineer")).toEqual({ flags: [] });
  });
});
