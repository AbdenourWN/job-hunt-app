/**
 * LaTeX for the CV and the letter, in your CV's design, and building PDFs with
 * MiKTeX's pdflatex. Text goes in escaped, so "&" or "C#" prints as itself, and **bold** becomes bold.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Cv } from "@/profile/cv";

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

// What pdflatex prints with the CV's fonts: Latin letters and common punctuation.
const UNPRINTABLE = /[^ -~ -ſ–—‘’“”•…€]/gu;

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
\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{mathptmx}
\usepackage[${opts.margins}]{geometry}
\usepackage{enumitem}
\usepackage{titlesec}
\usepackage{xcolor}
\usepackage{hyperref}

% Each letter maps to its text, so a tracking system reads the PDF as words.
\input{glyphtounicode}
\pdfgentounicode=1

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

/** The PDF could not be built; the message has pdflatex's error. */
export class LatexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LatexError";
  }
}

function run(cmd: string, args: string[], cwd: string): Promise<{ code: number; stdout: string; missing: boolean }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: 60_000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, stdout: String(stdout), missing: (err as NodeJS.ErrnoException | null)?.code === "ENOENT" });
    });
  });
}

/** pdflatex's first error in its log: the "!" line and the two after it. */
function errorOf(log: string): string {
  const lines = log.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith("!"));
  return at < 0 ? lines.slice(-5).join(" ").trim() : lines.slice(at, at + 3).join(" ").trim();
}

/**
 * Builds a PDF with pdflatex (MiKTeX, never installing a missing package by itself) in a temporary
 * folder, counts its pages from the log, and reads its text back with pdftotext.
 */
export const compilePdf: Compile = async (source) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-latex-"));
  try {
    writeFileSync(path.join(dir, "doc.tex"), source, "utf8");
    const latex = await run("pdflatex", ["-disable-installer", "-interaction=nonstopmode", "-halt-on-error", "doc.tex"], dir);
    if (latex.missing) throw new LatexError("pdflatex was not found: is MiKTeX installed and on the PATH?");
    const log = existsSync(path.join(dir, "doc.log")) ? readFileSync(path.join(dir, "doc.log"), "latin1") : latex.stdout;
    if (latex.code !== 0 || !existsSync(path.join(dir, "doc.pdf"))) throw new LatexError(`pdflatex could not build the PDF: ${errorOf(log)}`);

    const pages = Number(/Output written on [\s\S]*?\((\d+) pages?/.exec(log)?.[1]);
    const read = await run("pdftotext", ["-enc", "UTF-8", "doc.pdf", "-"], dir);
    if (read.missing) throw new LatexError("pdftotext was not found: it comes with Git for Windows (mingw64/bin) and must be on the PATH.");
    return { bytes: readFileSync(path.join(dir, "doc.pdf")), pages, text: read.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
