/**
 * Your CV for one job. Claude only chooses from cv.json: a summary, which lines each entry shows, and the
 * order of the skills inside each group. The code checks every choice, uses your default where one is
 * wrong, and builds the CV from your exact words in your design. Sections, groups and line order never change.
 * The line under your name can name the job's title (headline.ts). The one addition is a term you tick under a draft's fixes (fix.ts): it goes in a skill group of that job's CV only.
 */
import type { CvChoice, DraftFlag } from "@/db/schema";
import type { Cv } from "@/profile/cv";
import { headlineFor } from "./headline";
import { header, href, preamble, tex } from "./latex";

/** Claude's choices, as it answers them. */
export interface CvAnswer {
  summary: string;
  lines: { id: string; chosen: number[] }[];
  skills: { group: string; items: string[] }[];
}

type Entry = Cv["experience"][number] | Cv["projects"][number];
const entries = (cv: Cv): Entry[] => [...cv.experience, ...cv.projects];
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Your default: the first summary, the first lines of each entry up to its `show`, the skills as you listed them. */
export function defaultChoice(cv: Cv): CvChoice {
  return {
    summary: Object.keys(cv.summaries)[0],
    lines: Object.fromEntries(entries(cv).map((e) => [e.id, range(e.show)])),
    skills: Object.fromEntries(cv.skills.map((g) => [g.label, g.items])),
  };
}

const figures = (text: string) => text.match(/\d+/g) ?? [];

/** Each figure two or more of these lines state ("55"), with their numbers: such lines repeat one fact in other words. */
export function sharedFigures(lines: string[]): { figure: string; lines: number[] }[] {
  const at = new Map<string, number[]>();
  lines.forEach((line, i) => new Set(figures(line)).forEach((f) => at.set(f, [...(at.get(f) ?? []), i + 1])));
  return [...at].filter(([, ns]) => ns.length > 1).map(([figure, lines]) => ({ figure, lines }));
}

const sameItems = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** Claude's choices where they are valid, your default where they aren't, with a flag for each default used. */
export function checkChoice(cv: Cv, answer: CvAnswer): { choice: CvChoice; flags: DraftFlag[] } {
  const fallback = defaultChoice(cv);
  const flags: DraftFlag[] = [];
  const flag = (label: string, evidence: string | null = null) => flags.push({ check: "choice", label, evidence });

  let summary = answer.summary;
  if (!(summary in cv.summaries)) {
    flag(`Claude chose a summary that doesn't exist, so your "${fallback.summary}" summary is used`, summary);
    summary = fallback.summary;
  }

  const lines: CvChoice["lines"] = {};
  for (const e of entries(cv)) {
    const chosen = answer.lines.find((l) => l.id === e.id)?.chosen;
    if (e.show === e.lines.length || !chosen) {
      lines[e.id] = fallback.lines[e.id];
      continue;
    }
    const sorted = [...new Set(chosen)].sort((a, b) => a - b);
    const valid = sorted.length === e.show && sorted.every((n) => Number.isInteger(n) && n >= 1 && n <= e.lines.length);
    const repeated = valid ? (sharedFigures(sorted.map((n) => e.lines[n - 1]))[0]?.figure ?? null) : null;
    if (!valid) flag(`Claude's line choice for ${e.id} was not ${e.show} of its lines, so your first ${e.show} are used`, chosen.join(", "));
    else if (repeated) flag(`Claude chose two ${e.id} lines that state the same figure (${repeated}), so your first ${e.show} are used`, sorted.join(", "));
    lines[e.id] = valid && !repeated ? sorted : fallback.lines[e.id];
  }

  const skills: CvChoice["skills"] = {};
  for (const g of cv.skills) {
    const items = answer.skills.find((s) => s.group === g.label)?.items;
    if (items && !sameItems(items, g.items)) flag(`Claude changed the skills of "${g.label}" instead of only reordering them, so your order is used`, items.join(", "));
    skills[g.label] = items && sameItems(items, g.items) ? items : g.items;
  }

  return { choice: { summary, lines, skills }, flags };
}

/**
 * The same choice one line shorter, to bring a CV back to one page: the last line of the entry that shows
 * the most. When every entry is down to one line, one of `mayDrop` (a tailored CV's projects, the least relevant
 * last) goes whole. Null when nothing more can go.
 */
export function shorter(choice: CvChoice, mayDrop: string[] = []): { choice: CvChoice; cut: string } | null {
  const most = Object.entries(choice.lines).reduce<[string, number[]] | null>((m, e) => (!m || e[1].length > m[1].length ? e : m), null);
  if (!most || most[1].length <= 1) {
    const last = mayDrop.filter((id) => choice.lines[id]?.length).at(-1);
    return last ? { choice: { ...choice, lines: { ...choice.lines, [last]: [] } }, cut: last } : null;
  }
  const [id, shown] = most;
  return { choice: { ...choice, lines: { ...choice.lines, [id]: shown.slice(0, -1) } }, cut: `${id} line ${shown.at(-1)}` };
}

const items = (lines: string[]) => String.raw`\begin{cvitems}
${lines.map((l) => `  \\item ${l}`).join("\n")}
\end{cvitems}`;

const entry = (title: string, dates: string) => `\\entry{${tex(title)}}{${tex(dates)}}`;
const subentry = (text: string) => `\\subentry{${tex(text)}}`;
const shown = (e: Entry, choice: CvChoice) => (choice.lines[e.id] ?? range(e.show)).map((n) => tex(e.lines[n - 1]));

/** The CV's LaTeX for this choice. */
export function cvTex(cv: Cv, choice: CvChoice, tech = true): string {
  const experience = cv.experience.map((e) => [entry(e.role, e.dates), subentry(e.place ? `${e.company} — ${e.place}` : e.company), items(shown(e, choice))].join("\n"));
  const projects = cv.projects.filter((p) => choice.lines[p.id]?.length !== 0).map((p) => {
    const lines = shown(p, choice);
    if (p.links.length) lines[lines.length - 1] += ` ${p.links.map((l) => href(l.url, l.label)).join(" \\dotsep\\ ")}`;
    return [entry(p.name, ""), items(lines)].join("\n");
  });
  const education = cv.education.map((e) => [entry(e.degree, e.dates), subentry(e.school)].join("\n"));
  const section = (title: string, parts: string[]) => (parts.length ? `\\section{${title}}\n\n${parts.join("\n\n")}\n` : "");

  return String.raw`${preamble(cv, { title: "CV", size: "10pt", margins: "top=1.0cm,bottom=1.0cm,left=1.4cm,right=1.4cm" })}
% Plain capitals, not small caps: some readers (Poppler) split those into "P ROFESSIONAL S UMMARY".
\titleformat{\section}{\color{accent}\normalsize\bfseries}{}{0em}{\MakeUppercase}[\vspace{1pt}{\color{accent}\titlerule[0.8pt]}]
\titlespacing*{\section}{0pt}{7pt}{3pt}

\newcommand{\entry}[2]{\vspace{3pt}\noindent\textbf{\underline{#1}}\hfill\textit{\small #2}\par}
\newcommand{\subentry}[1]{\noindent{\itshape\small #1}\par\vspace{1pt}}

\newlist{cvitems}{itemize}{1}
\setlist[cvitems]{leftmargin=1.4em, topsep=1pt, itemsep=2pt, parsep=0pt, label=\textcolor{accent}{\small\textbullet}}

\newcommand{\skillrow}[2]{\noindent\textbf{#1:}\, #2\par\vspace{2pt}}

\begin{document}

${header(cv, headlineFor(cv, choice.title))}
${section("Professional Summary", [tex(cv.summaries[choice.summary])])}
${section(tech ? "Technical Skills" : "Skills", cv.skills.map((g) => `\\skillrow{${tex(g.label)}}{${tex((choice.skills[g.label] ?? g.items).join(", "))}}`))}
${section("Professional Experience", experience)}
${section("Projects", projects)}
${section("Education", education)}
${section("Additional", [
  `\\noindent\\textbf{Languages:} ${cv.languages.map(tex).join(" \\dotsep\\ ")}`,
  `\\noindent\\textbf{Soft Skills:} ${cv.softSkills.map(tex).join(" \\dotsep\\ ")}`,
])}
\end{document}
`;
}
