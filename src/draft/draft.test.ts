import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkChoice, cvTex, defaultChoice, shorter } from "./cv";
import { testCv } from "./fakes";
import { pdfPreview } from "./folder";
import { compilePdf, tex, unprintable } from "./latex";
import { letterTex } from "./letter";
import { cvForClaude } from "./prompt";
import { atsFlags, factFlags, hasTerm, lengthFlag, skillClaimFlags, writingFlags } from "./review";
import { canMakePdfs } from "./tectonic";

const skills = (cv = testCv()) => cv.skills.map((g) => ({ group: g.label, items: g.items }));

describe("text into LaTeX", () => {
  it("escapes what LaTeX treats as commands, sets **bold** in bold and turns dashes into LaTeX dashes", () => {
    expect(tex("C# & 50% of R&D_ops {x} ~ $5")).toBe("C\\# \\& 50\\% of R\\&D\\_ops \\{x\\} \\textasciitilde{} \\$5");
    expect(tex("Built **FastAPI + MongoDB** APIs")).toBe("Built \\textbf{FastAPI + MongoDB} APIs");
    expect(tex("Mar 2025 – Sep 2025 — Remote | Hybrid")).toBe("Mar 2025 -- Sep 2025 --- Remote \\,\\textbar\\, Hybrid");
  });

  it("leaves out characters the PDF can't print, and names them", () => {
    expect(tex("Hello 世界 café")).toBe("Hello  café");
    expect(unprintable(["Hello 世界", "café ✓"])).toEqual(["世", "界", "✓"]);
  });
});

describe("Claude's CV choices", () => {
  const cv = testCv();

  it("are kept when valid: lines in your order, skills reordered", () => {
    const { choice, flags } = checkChoice(cv, {
      summary: "web",
      lines: [{ id: "acme", chosen: [5, 1, 3] }],
      skills: [{ group: "Languages", items: ["Go", "C#", "Python", "TypeScript"] }],
    });
    expect(flags).toEqual([]);
    expect(choice).toEqual({
      summary: "web",
      lines: { acme: [1, 3, 5], site: [1] },
      skills: { Languages: ["Go", "C#", "Python", "TypeScript"], "Back-End": ["FastAPI", "Node.js", "REST APIs"] },
    });
  });

  it("fall back to your default, with a flag, when wrong", () => {
    const { choice, flags } = checkChoice(cv, {
      summary: "devops",
      lines: [{ id: "acme", chosen: [1, 2] }],
      skills: [{ group: "Languages", items: ["Python", "TypeScript", "C#", "Rust"] }],
    });
    expect(choice).toEqual(defaultChoice(cv));
    expect(flags.map((f) => f.label)).toEqual([
      `Claude chose a summary that doesn't exist, so your "backend" summary is used`,
      "Claude's line choice for acme was not 3 of its lines, so your first 3 are used",
      `Claude changed the skills of "Languages" instead of only reordering them, so your order is used`,
    ]);
  });

  it("never show two lines that state the same figure", () => {
    const { choice, flags } = checkChoice(cv, { summary: "backend", lines: [{ id: "acme", chosen: [1, 3, 4] }], skills: skills() });
    expect(choice.lines.acme).toEqual([1, 2, 3]);
    expect(flags[0]).toMatchObject({ check: "choice", label: "Claude chose two acme lines that state the same figure (40), so your first 3 are used" });
  });

  it("lose the last line of the longest entry when the CV must be shorter", () => {
    const cut = shorter(defaultChoice(cv));
    expect(cut).toMatchObject({ cut: "acme line 3", choice: { lines: { acme: [1, 2], site: [1] } } });
    expect(shorter({ ...defaultChoice(cv), lines: { acme: [2], site: [1] } })).toBeNull();
  });

  it("are asked for with numbered lines and the count to choose", () => {
    const text = cvForClaude(cv);
    expect(text).toContain("[acme] Software Engineering Intern, Acme & Co, Exampletown, Mar 2025 – Sep 2025. Choose 3 of these 5 lines:\n  1. Built a FastAPI service");
    expect(text).toContain("[site] Personal Site. All 1 shown:");
    expect(text).toContain("- backend: Backend engineer building APIs with Python and FastAPI and C# services.");
  });
});

describe("the free checks", () => {
  it("flag banned words in any form, banned openers and banned punctuation", () => {
    const flags = writingFlags(["I enjoy leveraging Python. Furthermore, I ship fast; every week. It works — mostly..."]);
    expect(flags.map((f) => f.label)).toEqual([`Banned word: "leveraging"`, `A sentence starts with "Furthermore"`, "A dash between clauses", "A semicolon", "An ellipsis"]);
    expect(flags[0].evidence).toBe("I enjoy leveraging Python.");
    expect(writingFlags(["I built a FastAPI service with 55 rules. It runs every 60 seconds."])).toEqual([]);
  });

  it("flag a number that is in none of your files or the posting, once", () => {
    const flags = factFlags(["I wrote 55 rules and cut costs by 40%. Again 40%."], "55 deterministic rules; the posting wants 3 years");
    expect(flags).toEqual([{ check: "facts", label: `"40" is not in your profile, your CV or the posting`, evidence: "I wrote 55 rules and cut costs by 40%." }]);
  });

  it("flag a skill the letter names that none of your job or project lines show you used", () => {
    const flags = skillClaimFlags(["My projects used TypeScript and Python. I built REST APIs in Go for them."], testCv());
    // TypeScript is shown by the Next.js line and Python by its own line; Go and REST APIs by none.
    expect(flags).toEqual([
      { check: "facts", label: `"Go" is named, but none of your job or project lines show you used it`, evidence: "I built REST APIs in Go for them." },
      { check: "facts", label: `"REST APIs" is named, but none of your job or project lines show you used it`, evidence: "I built REST APIs in Go for them." },
    ]);
  });

  it("flag a letter far from 250 to 330 words", () => {
    expect(lengthFlag({ company: "x", role: "x", greeting: "Dear Team,", paragraphs: ["word ".repeat(120)] })?.label).toBe("The letter has 120 words (the aim is 250 to 330)");
    expect(lengthFlag({ company: "x", role: "x", greeting: "Dear Team,", paragraphs: ["word ".repeat(150), "word ".repeat(140)] })).toBeNull();
  });

  it("read the CV as a tracking system would: short terms stand alone, dots and case don't matter", () => {
    expect(hasTerm("Skills: Google Cloud, NodeJS", "Go")).toBe(false);
    expect(hasTerm("Skills: Go, NodeJS", "Go")).toBe(true);
    expect(hasTerm("Skills: Go, NodeJS", "Node.js")).toBe(true);
    expect(hasTerm("C#, .NET", "C#")).toBe(true);
    expect(hasTerm("TypeScript, JavaScript", "Java")).toBe(false);
    expect(hasTerm("live WebSocket updates", "WebSockets")).toBe(true);
    expect(hasTerm("JavaScript and React", "JavaScript (ES6+)")).toBe(true);
    expect(hasTerm("Postgres-backed data", "PostgreSQL")).toBe(true);
    expect(hasTerm("FullStack engineer", "full-stack")).toBe(true);
    expect(hasTerm("on AWS and GCP", "AWS")).toBe(true);
    expect(hasTerm("LLM Integration", "LLMs")).toBe(true);
    expect(hasTerm("Built REST API design", "APIs")).toBe(true);
    expect(hasTerm("Built REST APIs", "API")).toBe(true);
    const flags = atsFlags("Test Person\ntest.person@example.com\nPython, FastAPI", testCv(), ["Python", "Kubernetes", "fastapi", "Go"]);
    expect(flags).toEqual([{ check: "ats", label: "The CV doesn't mention 2 of the 4 terms the posting asks for", evidence: "Kubernetes, Go" }]);
    expect(atsFlags("Python", testCv(), []).map((f) => f.label)).toEqual(["Your name doesn't read back from the CV's PDF", "Your email doesn't read back from the CV's PDF"]);
  });
});

describe.skipIf(!canMakePdfs())("building the PDFs with Tectonic", () => {
  it("builds a one-page CV whose text reads back whole", async () => {
    const cv = testCv();
    const pdf = await compilePdf(cvTex(cv, defaultChoice(cv)));
    expect(pdf.pages).toBe(1);
    expect(pdf.bytes.subarray(0, 4).toString()).toBe("%PDF");
    for (const text of ["Test Person", "test.person@example.com", "Acme & Co", "C#", "PROFESSIONAL SUMMARY", "Built a FastAPI service handling 40 requests per second."]) {
      expect(pdf.text.replace(/\s+/g, " ")).toContain(text);
    }
  }, 30_000);

  it("builds a one-page letter", async () => {
    const letter = { company: "Beta", role: "Backend Engineer", greeting: "Dear Hiring Team at Beta,", paragraphs: ["I build APIs with **FastAPI** & Python.", "Second paragraph."] };
    const pdf = await compilePdf(letterTex(testCv(), letter, "Berlin, Germany", new Date("2026-11-01T10:00:00Z")));
    expect(pdf.pages).toBe(1);
    const text = pdf.text.replace(/\s+/g, " ");
    for (const part of ["1 November 2026", "Beta Berlin, Germany", "Application for Backend Engineer", "Dear Hiring Team at Beta,", "I build APIs with FastAPI & Python.", "Kind regards, Test Person"]) {
      expect(text).toContain(part);
    }
  }, 30_000);

  it("keeps symbols, accents and joined letters as plain text", async () => {
    const cv = testCv();
    const line = "Cut office costs by €3,000 with an efficient “offline first” flow, for José Núñez, Łukasz Wójcik & Çağrı Öztürk.";
    cv.experience[0] = { ...cv.experience[0], show: 1, lines: [line] };
    const pdf = await compilePdf(cvTex(cv, defaultChoice(cv)));
    expect(pdf.text.replace(/\s+/g, " ")).toContain(line);
  }, 30_000);

  it("has every letter the texts may hold", async () => {
    const all = [...Array.from({ length: 0x17f - 0xa1 + 1 }, (_, i) => String.fromCodePoint(0xa1 + i)), ..."ȘșȚț‐‑−‚„‹›•…€™→≤≥"];
    const letters = all.filter((c) => !unprintable([c]).length);
    const source = cvTex(testCv(), defaultChoice(testCv())).replace("\\begin{document}", () => `\\begin{document}\n${letters.map(tex).join(" ")}\n\n`);
    const { text } = await compilePdf(source);
    const read = text.normalize("NFKC"); // "µ" reads back as the Greek letter it looks like
    expect(letters.filter((c) => !text.includes(c) && !read.includes(c.normalize("NFKC")))).toEqual([]);
    expect(all.filter((c) => !letters.includes(c))).toEqual([..."\u00adĸŉŦŧ"]);
  }, 30_000);

  it("draws the first page as a picture", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-preview-"));
    const file = path.join(dir, "cv.pdf");
    writeFileSync(file, (await compilePdf(cvTex(testCv(), defaultChoice(testCv())))).bytes);
    const png = await pdfPreview(file);
    rmSync(dir, { recursive: true });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1190, 1682]); // A4 at 144 dots per inch
  }, 30_000);

  it("says what failed when LaTeX can't build it", async () => {
    await expect(compilePdf("\\documentclass{article}\\begin{document}\\undefinedcommand\\end{document}")).rejects.toThrow(/could not be built: ! Undefined control sequence/);
  }, 30_000);
});
