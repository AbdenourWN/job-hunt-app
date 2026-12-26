/**
 * LaTeX for the CV and the letter, in your CV's design, and building PDFs with Tectonic (tectonic.ts). Text goes in escaped, so "&" or "C#" prints as itself, and **bold** becomes bold.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Cv } from "@/profile/cv";
import { canMakePdfs, tectonicArgs, tectonicEnv, tectonicExe } from "./tectonic";

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&": "\\&",
  "#": "\\#",
  "%": "\\%",
  _: "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\,\\textbar\\,",
  "–": "--",
  "—": "---",
};

// What the CV's font prints: Latin letters (all but ĸ, ŉ, Ŧ and ŧ), common punctuation and a few signs.
const UNPRINTABLE = /[^ -~\u00a0-\u00ac\u00ae-\u0137\u0139-\u0148\u014a-\u0165\u0168-\u017fȘșȚț–—‐‑−‘’“”‚„‹›•…€™→≤≥]/gu;

/** The characters in these texts that the PDF can't print, so they are left out of it. */
export const unprintable = (texts: string[]) => [...new Set(texts.join("").replace(/\s/g, " ").match(UNPRINTABLE) ?? [])];

/** Plain text as LaTeX: special characters escaped, **bold** set in bold, unprintable characters left out. */
export function tex(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(UNPRINTABLE, "")
    .split("**")
    .map((part, i) => {
      const escaped = part.replace(/[\\{}$&#%_^~<>|–—]/g, (c) => SPECIAL[c]);
      return i % 2 ? `\\textbf{${escaped}}` : escaped;
    })
    .join("");
}

/** A link, its address escaped as \href needs it. */
export const href = (url: string, label: string) => `\\href{${url.replace(/[%#\\]/g, (c) => `\\${c}`)}}{${tex(label)}}`;

/** The packages, colours and spacing both documents share. */
export function preamble(cv: Cv, opts: { title: string; size: "10pt" | "11pt"; margins: string }): string {
  return String.raw`\documentclass[${opts.size},a4paper]{article}
\usepackage{fontspec}
% A Times whose letters are never joined ("fi", "ff"), so a tracking system reads each word as plain letters.
\setmainfont{texgyretermes}[Ligatures={NoCommon}, Extension=.otf, UprightFont=*-regular, BoldFont=*-bold, ItalicFont=*-italic, BoldItalicFont=*-bolditalic]
\usepackage[${opts.margins}]{geometry}
\usepackage{enumitem}
\usepackage{titlesec}
\usepackage{xcolor}
\usepackage{hyperref}

\definecolor{ink}{HTML}{1A1A1A}
\definecolor{accent}{HTML}{1F3A5F}
\definecolor{linkblue}{HTML}{1A5DAB}
\color{ink}
\hypersetup{colorlinks=true, urlcolor=linkblue, linkcolor=linkblue, pdfnewwindow=true,
  pdftitle={${tex(`${cv.name} - ${opts.title}`)}}, pdfauthor={${tex(cv.name)}}}

\setlength{\parindent}{0pt}
\pagestyle{empty}
% Words are never split across two lines, so a tracking system reads each one whole.
\hyphenpenalty=10000
\exhyphenpenalty=10000
\emergencystretch=3em

\newcommand{\dotsep}{\,{\color{accent}\textbullet}\,}
`;
}

/** Your name, headline and contact line, as at the top of your CV. A job's own headline takes the place of yours. */
export function header(cv: Cv, headline = cv.headline): string {
  const { location, phone, email, links } = cv.contact;
  const contact = [tex(location), tex(phone).replace(/ /g, "~"), href(`mailto:${email}`, email), ...links.map((l) => href(l.url, l.label))];
  return String.raw`\begin{center}
  {\color{accent}\fontsize{23}{26}\selectfont\bfseries ${tex(cv.name)}}\\[3pt]
  {\large ${tex(headline)}}\\[4pt]
  {\small ${contact.join(" \\dotsep\\ ")}}
\end{center}
`;
}

/** A built PDF: its bytes, its page count, and its text as a tracking system would read it. */
export interface Pdf {
  bytes: Buffer;
  pages: number;
  text: string;
}

export type Compile = (source: string) => Promise<Pdf>;

/** The PDF could not be built; the message has LaTeX's error. */
export class LatexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LatexError";
  }
}

/** Runs Tectonic on a file. Everything it says, errors included, comes back as one text. Its first run is slow on a slow computer. */
function runOnce(file: string, cwd: string): Promise<{ ok: boolean; said: string }> {
  return new Promise((resolve) => {
    execFile(tectonicExe(), tectonicArgs(file), { cwd, env: tectonicEnv(), timeout: 180_000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, said: `${stdout}\n${stderr}` });
    });
  });
}

// One PDF at a time: on its first run Tectonic prepares a file that two at once would both try to save, and one would fail.
let last: Promise<unknown> = Promise.resolve();
function run(file: string, cwd: string): Promise<{ ok: boolean; said: string }> {
  const mine = last.then(async () => {
    const built = await runOnce(file, cwd);
    // Another program did the same just now, and what it saved is there to use.
    return !built.ok && built.said.includes("cannot write format file") ? runOnce(file, cwd) : built;
  });
  last = mine;
  return mine;
}

/** LaTeX's first error in its log (the "!" line and the two after it), or Tectonic's own. */
function errorOf(log: string, said: string): string {
  const lines = log.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith("!"));
  if (at >= 0) return lines.slice(at, at + 3).join(" ").trim();
  return /^error: (.+)$/m.exec(said)?.[1] ?? "it stopped without saying why";
}

/** Builds a PDF in a temporary folder, then reads its pages and text back as a tracking system would. */
export const compilePdf: Compile = async (source) => {
  if (!canMakePdfs()) throw new LatexError("Tectonic, which makes the PDFs, isn't here: run npm run get-tectonic in the app's folder.");
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-latex-"));
  try {
    mkdirSync(tectonicEnv().TECTONIC_CACHE_DIR, { recursive: true });
    writeFileSync(path.join(dir, "doc.tex"), source, "utf8");
    const built = await run("doc.tex", dir);
    const pdf = path.join(dir, "doc.pdf");
    const log = path.join(dir, "doc.log");
    if (!built.ok || !existsSync(pdf)) throw new LatexError(`The PDF could not be built: ${errorOf(existsSync(log) ? readFileSync(log, "utf8") : "", built.said)}`);
    const bytes = readFileSync(pdf);
    const { extractText, getDocumentProxy } = await import("unpdf");
    const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true });
    return { bytes, pages: totalPages, text };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
