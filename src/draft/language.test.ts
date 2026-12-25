import { describe, expect, it } from "vitest";
import { testCandidate } from "@/candidate/fakes";
import type { Candidate } from "@/candidate/words";
import type { CheckInput } from "@/checks/rules";
import { messageFlags } from "@/contacts/message";
import { testCv } from "./fakes";
import { draftLanguage, messageLanguage, writeIn } from "./language";
import { letterDate, letterTex, letterText } from "./letter";
import { unprintable } from "./latex";
import { factFlags, writingFlags } from "./review";
import { WRITABLE } from "@/lib/languages";
import { letterWords } from "./language";

const job = (postingLanguage?: string, description: string | null = null) => ({ title: "Nurse", location: null, countries: [], description, details: { postingLanguage } }) as unknown as CheckInput;
const speaks = (languages: Candidate["languages"], writeInChoice?: Candidate["writeIn"]): Candidate => ({ ...testCandidate, languages, writeIn: writeInChoice });
const german = { greeting: "Guten Tag,", company: "Acme", role: "Pflegefachkraft", paragraphs: ["Ich arbeite seit vier Jahren auf einer Station."], lang: "de" };

describe("the language to write in", () => {
  it("is the posting's when you can work in it, and English otherwise", () => {
    const both = speaks([{ name: "English", level: "work" }, { name: "German", level: "work" }, { name: "Dutch", level: "some" }]);
    expect(writeIn(job("de"), both)).toBe("de");
    expect(writeIn(job("nl"), both)).toBe("en");
    expect(writeIn(job("fr"), both)).toBe("en");
    expect(writeIn(job(), both)).toBe("en");
    expect(writeIn(job("de"), speaks(both.languages, "english"))).toBe("en");
  });

  it("stays English for what the PDFs can't print, and for an older install", () => {
    expect(writeIn(job("ar"), testCandidate)).toBe("en");
    expect(writeIn(job("fr"), testCandidate)).toBe("en");
  });

  it("is one you work in when you speak no English and the posting's language is unclear", () => {
    expect(writeIn(job(), speaks([{ name: "German", level: "work" }]))).toBe("de");
  });

  it("reads Norwegian by either code", () => {
    expect(writeIn(job("nb"), speaks([{ name: "Norwegian", level: "work" }]))).toBe("no");
  });

  it("is named in the requests only when it isn't English", () => {
    expect(draftLanguage("en")).toEqual([]);
    expect(messageLanguage()).toEqual([]);
    expect(draftLanguage("de")[0]).toContain("in German");
    expect(messageLanguage("fr")[0]).toContain("Cordialement,");
  });
});

describe("a letter in another language", () => {
  it("has its closing, its heading and its date in that language", () => {
    expect(letterText(german, "Test Person")).toMatch(/Mit freundlichen Grüßen\nTest Person$/);
    expect(letterDate(new Date("2026-11-01T10:00:00Z"), "de")).toBe("1. November 2026");
    const tex = letterTex(testCv(), german, "Berlin", new Date("2026-11-01T10:00:00Z"));
    expect(tex).toContain("Bewerbung: Pflegefachkraft");
    expect(tex).not.toContain("Kind regards");
    expect(letterText({ ...german, lang: undefined }, "Test Person")).toMatch(/Kind regards,\nTest Person$/);
  });

  it("has fixed words and dates the PDF can print, in every language offered", () => {
    for (const lang of Object.keys(WRITABLE)) {
      const w = letterWords(lang);
      expect([lang, unprintable([w.closing, w.about("X"), letterDate(new Date("2026-03-01T10:00:00Z"), lang)])]).toEqual([lang, []]);
      if (lang !== "en") expect(w.closing).not.toBe("Kind regards,");
    }
  });

  it("is checked for punctuation but not for English words, and reads a decimal comma as the CV's point", () => {
    expect(writingFlags(["Ein robust gebautes System."], "de")).toEqual([]);
    expect(writingFlags(["Ich pflege; ich lerne."], "de")).toHaveLength(1);
    expect(factFlags(["Note 3,5 von 4"], "Grade 3.5 of 4")).toEqual([]);
    const texts = { subject: "Bewerbung", email: "Hallo Dana, ein robust gebautes System.", note: "Hallo Dana,", followUp: "Hallo Dana," };
    expect(messageFlags(texts, { name: "Dana Tester" }, "", testCv(), "", false, "de")).toEqual([]);
    expect(messageFlags(texts, { name: "Dana Tester" }, "", testCv(), "", false)).toHaveLength(1);
  });
});
