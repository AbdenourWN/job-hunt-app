/**
 * The cover letter's LaTeX: your CV's header, colours and font, then the date, the company, the role,
 * Claude's paragraphs and your name. One page.
 */
import type { Letter } from "@/db/schema";
import type { Cv } from "@/profile/cv";
import { letterWords } from "./language";
import { header, preamble, tex } from "./latex";

/** The letter as plain text, to paste into a form's cover letter box. */
export function letterText(letter: Letter, name: string): string {
  return [letter.greeting, ...letter.paragraphs.map((p) => p.replace(/\*\*/g, "")), `${letterWords(letter.lang).closing}\n${name}`].join("\n\n");
}

/** "1 November 2026", as the letter's language writes it. */
export const letterDate = (date: Date, lang = "en") => new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { day: "numeric", month: "long", year: "numeric" }).format(date);

/** The letter's LaTeX; `location` is the job's place, under the company's name, and `headline` the CV's for this job. */
export function letterTex(cv: Cv, letter: Letter, location: string | null, date: Date, headline?: string): string {
  const to = [letter.company, location].filter(Boolean).map((t) => tex(t!));
  return String.raw`${preamble(cv, { title: "Cover Letter", size: "11pt", margins: "top=1.2cm,bottom=1.5cm,left=2.2cm,right=2.2cm" })}
\setlength{\parskip}{8pt}

\begin{document}

${header(cv, headline)}
\vspace{10pt}

${tex(letterDate(date, letter.lang))}

${to.join("\\\\\n")}

{\color{accent}\bfseries ${tex(letterWords(letter.lang).about(letter.role))}}

${tex(letter.greeting)}

${letter.paragraphs.map(tex).join("\n\n")}

${tex(letterWords(letter.lang).closing)}\\[4pt]
${tex(cv.name)}

\end{document}
`;
}
