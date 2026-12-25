/**
 * What turns a draft's words and choices into a checked draft: the free checks on the words, and the two PDFs in
 * a new folder. A new draft and a fixed one both go through here, so a fix is checked exactly like a first draft.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Job } from "@/db/jobs";
import type { CvChoice, DraftFlag, Letter } from "@/db/schema";
import type { Cv } from "@/profile/cv";
import { cvTex, shorter } from "./cv";
import { headlineFor } from "./headline";
import { LatexError, unprintable, type Compile } from "./latex";
import { letterTex } from "./letter";
import { draftPosting } from "./prompt";
import { atsFlags, factFlags, lengthFlag, skillClaimFlags, writingFlags } from "./review";

type Answers = { question: string; answer: string }[];

// Letters that don't split into a plain letter and an accent.
const OWN_LETTERS: Record<string, string> = { ł: "l", ø: "o", æ: "ae", œ: "oe", ß: "ss", đ: "d", ı: "i" };

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // the accents NFD split off
    .replace(/[łøæœßđı]/g, (c) => OWN_LETTERS[c])
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");

/** A new folder for this job's draft, named by the company the letter addresses: an earlier draft's folder is never written over. */
function newFolder(root: string, job: Job, company: string): string {
  const base = `${job.id}-${slug(`${company} ${job.title}`)}`;
  let name = base;
  for (let n = 2; existsSync(path.join(root, name)); n++) name = `${base}-${n}`;
  mkdirSync(path.join(root, name), { recursive: true });
  return name;
}

/** Everything the app wrote in your name: the greeting, the letter's paragraphs and the form answers. */
export const writtenTexts = (letter: Letter, answers: Answers) => [letter.greeting, ...letter.paragraphs, ...answers.map((a) => a.answer)];

/** What a number or a claim may come from: your files and the posting. */
export const factSources = (profile: string, cv: Cv, job: Job) => [profile, JSON.stringify(cv), job.title, job.company, job.description ?? draftPosting(job)].join("\n");

/** The free checks on the words. */
export function wordChecks(letter: Letter, answers: Answers, profile: string, cv: Cv, job: Job): DraftFlag[] {
  const written = writtenTexts(letter, answers);
  const flags: DraftFlag[] = [...writingFlags(written, letter.lang), ...factFlags(written, factSources(profile, cv, job)), ...skillClaimFlags(written, cv)];
  const length = lengthFlag(letter);
  if (length) flags.push(length);
  const odd = unprintable([letter.role, ...written]);
  if (odd.length) flags.push({ check: "pdf", label: "Characters the PDF can't print were left out", evidence: odd.join(" ") });
  return flags;
}

export interface Files {
  cv: Cv;
  job: Job;
  letter: Letter;
  keywords: string[];
  choice: CvChoice;
  /** Entries that may be left out whole to fit the page: a tailored CV's projects. */
  mayDrop?: string[];
  compile: Compile;
  /** Software work: the CV's skills are headed "Technical Skills". */
  tech: boolean;
  /** The folder that holds the drafts' folders. */
  root: string;
}

/** Builds the two PDFs, cutting CV lines until it fits one page, and writes them with their LaTeX into a new folder. */
async function buildFiles({ cv, job, letter, keywords, choice: start, compile, tech, root, mayDrop }: Files) {
  const flags: DraftFlag[] = [];
  let choice = start;
  let cvSource = cvTex(cv, choice, tech);
  let cvPdf = await compile(cvSource);
  const cut: string[] = [];
  for (let next = shorter(choice, mayDrop); cvPdf.pages > 1 && next; next = shorter(choice, mayDrop)) {
    choice = next.choice;
    cut.push(next.cut);
    cvSource = cvTex(cv, choice, tech);
    cvPdf = await compile(cvSource);
  }
  if (cut.length) flags.push({ check: "pages", label: `The CV ran over one page, so ${cut.length} line${cut.length > 1 ? "s were" : " was"} left out`, evidence: cut.join(", ") });
  if (cvPdf.pages > 1) flags.push({ check: "pages", label: `The CV is ${cvPdf.pages} pages`, evidence: null });

  const letterSource = letterTex(cv, letter, job.location, new Date(), headlineFor(cv, choice.title));
  const letterPdf = await compile(letterSource);
  if (letterPdf.pages > 1) flags.push({ check: "pages", label: `The letter is ${letterPdf.pages} pages`, evidence: null });
  flags.push(...atsFlags(cvPdf.text, cv, keywords));

  const folder = newFolder(root, job, letter.company);
  const write = (name: string, data: string | Buffer) => writeFileSync(path.join(root, folder, name), data);
  write(`${cv.name} - CV.pdf`, cvPdf.bytes);
  write("cv.tex", cvSource);
  write(`${cv.name} - Cover Letter.pdf`, letterPdf.bytes);
  write("letter.tex", letterSource);
  return { folder: folder as string | null, choice, flags, failed: false };
}

/** The PDFs and what their checks found. When LaTeX fails the draft is kept without them, and a flag says why. */
export async function draftFiles(files: Files) {
  try {
    return await buildFiles(files);
  } catch (err) {
    if (!(err instanceof LatexError)) throw err;
    return { folder: null, choice: files.choice, flags: [{ check: "pdf" as const, label: "The PDFs could not be built", evidence: err.message }], failed: true };
  }
}
