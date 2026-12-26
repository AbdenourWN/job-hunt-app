import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { strictSchema } from "@/ai/strict";
import { jsonSchemaOf } from "@/claude/ask";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { getImport, retryImport, startImport } from "@/db/imports";
import { notifications, runs } from "@/db/schema";
import { tick } from "@/worker/loop";
import { resumeHandler } from "@/worker/resume";
import { Cv } from "./cv";
import { fromForm } from "./cv-form";
import { MAX_RESUME_BYTES, resumeText, ResumeError, tidy } from "./extract";
import { draftCv, draftProfile, RESUME_SYSTEM, ResumeAnswer, writtenSummaries } from "./import";

// A made-up person: no real data in tests.
const ANSWER: ResumeAnswer = {
  cv: {
    name: "Test Person",
    headline: "Backend Engineer",
    contact: { location: "Testville", phone: "+00 000", email: "test@example.com", links: [{ label: "GitHub", url: "https://github.com/test" }, { label: "", url: " " }] },
    summaries: [
      { name: "backend", text: "Backend engineer who builds APIs.", fromResume: true },
      { name: "Data Science", text: "Engineer who works with data.", fromResume: false },
      { name: "empty", text: " ", fromResume: false },
    ],
    skills: [{ label: "Languages", items: ["Python", " ", "Go"] }, { label: "Empty", items: [] }],
    experience: [{ role: "Intern", company: "Acme", place: "", dates: "2025", lines: ["Built an **API**.", "Wrote tests.", "Fixed bugs.", "Wrote docs.", "Ran demos."] }],
    projects: [{ name: "Website", links: [], lines: ["Made a website."] }],
    education: [{ degree: "BSc", school: "Test University", dates: "2021 – 2025" }],
    languages: ["English (Fluent)"],
    softSkills: [],
  },
  profile: { intro: "Test Person, backend engineer.", sections: [{ title: "Skills", body: "Python, Go" }, { title: "Hobbies", body: "Chess" }, { title: "Deal-breakers", body: "" }] },
  background: "a backend engineer with one internship",
  questions: ["Which countries may you work in without a visa?"],
};

describe("the draft from a resume", () => {
  it("becomes a CV that passes the check once saved", () => {
    const cv = draftCv(ANSWER);
    expect(cv.summaries.map((s) => s.id)).toEqual(["backend", "data-science"]);
    expect(cv.contact.links).toEqual([{ label: "GitHub", url: "https://github.com/test" }]);
    expect(cv.skills).toEqual([{ label: "Languages", items: ["Python", "Go"] }]);
    expect(cv.experience[0]).toMatchObject({ id: "", show: 4 });
    const saved = Cv.parse(fromForm(cv));
    expect(saved.experience[0].id).toBe("acme");
    expect(writtenSummaries(ANSWER)).toEqual(["data-science"]);
  });

  it("becomes a profile with every usual section, plus the extra ones it filled", () => {
    const p = draftProfile(ANSWER);
    expect(p.intro).toBe("Test Person, backend engineer.");
    expect(p.sections.map((s) => s.title)).toEqual(["Work authorization and location", "Languages", "Experience", "Skills", "What you want", "Deal-breakers", "Hobbies"]);
    expect(p.sections.find((s) => s.title === "Skills")?.body).toBe("Python, Go");
  });

  it("has a shape any AI can answer in, and tells the AI not to invent", () => {
    const schema = strictSchema(jsonSchemaOf(ResumeAnswer)) as { required: string[] };
    expect(schema.required).toEqual(["cv", "profile", "background", "questions"]);
    expect(RESUME_SYSTEM).toMatch(/Never invent or guess a fact/);
    expect(RESUME_SYSTEM).toMatch(/Work authorization and location/);
  });
});

/** A one-page PDF with this text and a link, built by hand: offsets computed so any reader accepts it. */
function tinyPdf(text: string, url: string): Uint8Array {
  // One line per sentence: a line that runs off the page is cut by the reader.
  const lines = text.split(/(?<=\.) /).map((l) => `(${l}) Tj 0 -14 Td`);
  const stream = `BT /F1 10 Tf 72 740 Td ${lines.join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    `<< /Type /Annot /Subtype /Link /Rect [72 700 300 730] /A << /S /URI /URI (${url}) >> >>`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

const LONG = "Test Person, backend engineer at Acme. Built APIs in Python and Go for payments. ".repeat(4);

describe("reading a resume file", () => {
  it("reads a PDF's text and the links hidden behind its words", async () => {
    const text = await resumeText("resume.pdf", tinyPdf(LONG, "https://github.com/test"));
    expect(text).toContain("Test Person, backend engineer at Acme.");
    expect(text).toContain("Links in the file:\nhttps://github.com/test");
  });

  it("reads a Word file", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${LONG}</w:t></w:r></w:p></w:body></w:document>`);
    const text = await resumeText("resume.docx", await zip.generateAsync({ type: "uint8array" }));
    expect(text).toContain("Built APIs in Python and Go for payments.");
    await expect(resumeText("broken.docx", new Uint8Array([80, 75, 3, 4]))).rejects.toThrow(/can't be read/);
  });

  it("reads text and .tex files, dropping LaTeX comments", async () => {
    const tex = new TextEncoder().encode(`% private note\n\\section{Experience}\n${LONG} 100\\% done % another note`);
    const text = await resumeText("cv.tex", tex);
    expect(text).not.toContain("private note");
    expect(text).not.toContain("another note");
    expect(text).toContain("100\\% done");
  });

  it("says what's wrong with a file it can't use", async () => {
    await expect(resumeText("cv.doc", new Uint8Array(10))).rejects.toThrow(/\.docx or PDF/);
    await expect(resumeText("cv.png", new Uint8Array(10))).rejects.toThrow(ResumeError);
    await expect(resumeText("cv.txt", new TextEncoder().encode("Too short."))).rejects.toThrow(/almost no text/);
    await expect(resumeText("cv.pdf", new TextEncoder().encode("not a pdf"))).rejects.toThrow(/can't be opened/);
    await expect(resumeText("cv.pdf", new Uint8Array(MAX_RESUME_BYTES + 1))).rejects.toThrow(/over 5 MB/);
  });

  it("tidies spacing", () => {
    expect(tidy("a  \t b\r\n\r\n\r\n\r\nc \n d\u00a0e")).toBe("a b\n\nc\nd e");
  });
});

describe("the resume run", () => {
  let db: AppDb;
  beforeEach(() => {
    db = openDb(":memory:");
    applyMigrations(db);
  });

  const fake = () => vi.fn<ClaudeRunner>(async () => ({ json: { type: "result", subtype: "success", is_error: false, structured_output: ANSWER, total_cost_usd: 0.03, usage: {} }, output: "", code: 0, durationMs: 20_000 }));

  it("asks once, keeps the draft and says it's ready to review", async () => {
    const imported = startImport(db, "resume.pdf", LONG);
    const claude = fake();
    await tick(db, { resume: resumeHandler(claude) });
    expect(claude).toHaveBeenCalledTimes(1);
    expect(claude.mock.calls[0][1]).toContain("The resume (resume.pdf):");
    expect(getImport(db, imported.id)?.draft).toEqual(ANSWER);
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "Read resume.pdf: 1 job, 1 project, 2 skills, 1 question for you" });
    expect(db.select().from(notifications).get()).toMatchObject({ kind: "profile", href: `/settings/import/${imported.id}` });
  });

  it("can read the same text again, dropping the old draft", async () => {
    const imported = startImport(db, "Pasted text", LONG);
    await tick(db, { resume: resumeHandler(fake()) });
    expect(retryImport(db, imported.id)).toBe(true);
    expect(getImport(db, imported.id)?.draft).toBeNull();
    expect(retryImport(db, 999)).toBe(false);
  });
});
