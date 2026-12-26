/**
 * Your profile (private/profile.md) as the editor sees it: a short intro under "# Candidate profile", then
 * "## " sections. The AI reads the text as it is; the sections only make it easier to fill in and keep tidy.
 */

export interface ProfileSection {
  title: string;
  body: string;
}

export interface ProfileDoc {
  /** Who you are in a line or two: the text before the first section. */
  intro: string;
  sections: ProfileSection[];
}

export const PROFILE_TITLE = "Candidate profile";

/** The sections a new profile starts with, and what each is for. The AI needs these to judge a job fairly. */
export const SUGGESTED_SECTIONS: readonly { title: string; hint: string }[] = [
  { title: "Work authorization and location", hint: "Where you live, where you may work without a visa, where you'd need sponsorship, and whether you'd move." },
  { title: "Languages", hint: "Each language and your level, for example English (fluent), Dutch (A2)." },
  { title: "Experience", hint: "Your jobs and internships in a few lines: what you did, with what, and for how long." },
  { title: "Skills", hint: "The skills you'd be tested on, strongest first. Only what you can back up in an interview." },
  { title: "What you want", hint: "The roles, seniority, work mode (remote, hybrid, office) and kind of company you're after." },
  { title: "Deal-breakers", hint: "What makes a job a no for you: for example a language you don't speak, night shifts, or full-time office." },
];

export function hintFor(title: string): string | undefined {
  const t = title.trim().toLowerCase();
  return SUGGESTED_SECTIONS.find((s) => t.startsWith(s.title.toLowerCase()) || s.title.toLowerCase().startsWith(t))?.hint;
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A section's lines, without their bullets. Empty when the profile hasn't got it. */
export function sectionLines(doc: ProfileDoc, title: string): string[] {
  const body = doc.sections.find((s) => sameTitle(s.title, title))?.body ?? "";
  return body.split("\n").map((l) => l.replace(/^\s*[-*•]\s+/, "").trim()).filter(Boolean);
}

/** The profile with this section holding these lines, as a list. No lines: the section goes. */
export function withSectionLines(doc: ProfileDoc, title: string, lines: string[]): ProfileDoc {
  const body = lines.map((l) => `- ${l}`).join("\n");
  const has = doc.sections.some((s) => sameTitle(s.title, title));
  if (!lines.length) return { ...doc, sections: doc.sections.filter((s) => !sameTitle(s.title, title)) };
  return { ...doc, sections: has ? doc.sections.map((s) => (sameTitle(s.title, title) ? { ...s, body } : s)) : [...doc.sections, { title, body }] };
}

/** Splits the markdown into the intro and its "## " sections. Text before any heading counts as the intro. */
export function parseProfile(markdown: string): ProfileDoc {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const intro: string[] = [];
  const sections: { title: string; lines: string[] }[] = [];
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) sections.push({ title: heading[1], lines: [] });
    else if (sections.length) sections[sections.length - 1].lines.push(line);
    else if (!/^#\s/.test(line)) intro.push(line);
  }
  return { intro: intro.join("\n").trim(), sections: sections.map((s) => ({ title: s.title, body: s.lines.join("\n").trim() })) };
}

/** The markdown the AI reads. Sections with no title and no text are left out. */
export function formatProfile(doc: ProfileDoc): string {
  const parts = [`# ${PROFILE_TITLE}`, doc.intro.trim()];
  for (const s of doc.sections) {
    const title = s.title.trim().replace(/\s+/g, " ");
    const body = s.body.trim();
    if (!title && !body) continue;
    parts.push(`## ${title || "Notes"}${body ? `\n\n${body}` : ""}`);
  }
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}
