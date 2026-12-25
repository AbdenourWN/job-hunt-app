/**
 * The text of a resume file, read on this computer: PDF (unpdf, with the links hidden behind words), Word .docx
 * (mammoth), or a .tex, .md or .txt file as it is. The file itself is never kept or sent anywhere.
 */
import { MAX_RESUME_CHARS } from "./import";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

/** A resume the app can't read, worded for you. */
export class ResumeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeError";
  }
}

/** Tidies text out of a file: one space between words, at most one empty line, no trailing spaces. */
export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A .tex file without its comments: the AI reads the commands fine. */
const withoutTexComments = (tex: string) => tex.replace(/(^|[^\\])%.*$/gm, "$1");

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractLinks, extractText, getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch {
    throw new ResumeError("This PDF can't be opened: it may be damaged or locked with a password.");
  }
  const { text } = await extractText(pdf, { mergePages: true });
  const { links } = await extractLinks(pdf).catch(() => ({ links: [] as string[][] }));
  const urls = [...new Set(links.flat().filter((u) => /^https?:\/\//i.test(u) || /^mailto:/i.test(u)))];
  return urls.length ? `${text}\n\nLinks in the file:\n${urls.join("\n")}` : text;
}

async function docxText(bytes: Uint8Array): Promise<string> {
  const mammoth = (await import("mammoth")).default;
  try {
    return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  } catch {
    throw new ResumeError("This Word file can't be read. Save it again as .docx or PDF and try once more.");
  }
}

/** The text of a resume file, tidied and cut to what one request sends. */
export async function resumeText(name: string, bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength > MAX_RESUME_BYTES) throw new ResumeError("This file is over 5 MB. Export a smaller PDF, or paste the text.");
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  let text: string;
  if (ext === "pdf") text = await pdfText(bytes);
  else if (ext === "docx") text = await docxText(bytes);
  else if (ext === "doc") throw new ResumeError("Old Word files (.doc) can't be read. Save it as .docx or PDF first.");
  else if (ext === "tex") text = withoutTexComments(new TextDecoder().decode(bytes));
  else if (ext === "txt" || ext === "md") text = new TextDecoder().decode(bytes);
  else throw new ResumeError("Pick a PDF, a Word file (.docx), a .tex file or a text file.");
  const clean = tidy(text);
  if (clean.replace(/\s/g, "").length < 200) {
    throw new ResumeError(ext === "pdf" ? "This PDF has almost no text: it may be a scanned image. Paste your resume's text instead." : "This file has almost no text in it.");
  }
  return clean.slice(0, MAX_RESUME_CHARS);
}
