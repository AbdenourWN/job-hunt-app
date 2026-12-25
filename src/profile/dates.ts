/**
 * Whether your jobs' dates read the same way. A tracking system works out your years of experience from them, and a
 * job with no month, or dates written in several ways, can come out wrong. Advice only: saving never waits for it.
 */
export type DateStyle = "short" | "long" | "month" | "numeric" | "year" | "other";

const NOW = /^(present|now|today|current|ongoing|heute|aujourd'hui|actualidad|heden|oggi|atual)$/i;

/** How one date is written: "Feb 2026" short, "February 2026" long, "May 2026" either ("month"), "02/2026" numeric, "2026" year. Null for "Present". */
export function dateStyle(text: string): DateStyle | null {
  const t = text.trim();
  if (NOW.test(t)) return null;
  if (/^\d{4}$/.test(t)) return "year";
  if (/^(\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2})$/.test(t)) return "numeric";
  const month = /^(\p{L}+)\.?,? \d{4}$/u.exec(t)?.[1];
  if (!month) return "other";
  return month.length > 4 ? "long" : /^(may|mai|june|july|juni|juli|juin|mars)$/i.test(month) ? "month" : "short";
}

/** "Mar 2025 – Sep 2025" → its dates. A hyphen inside "2026-02" doesn't split it. */
const sides = (dates: string) => dates.split(/\s*[–—]\s*|\s+-\s+|\s+to\s+|(?<=\d{4})-(?=\d{4}\b)/).filter((s) => s.trim());

/** What to change in your jobs' dates, in a sentence each. Empty when they all read the same way. */
export function dateAdvice(jobs: { role: string; company: string; dates: string }[]): string[] {
  const dated = jobs.filter((j) => j.dates.trim()).map((j) => ({ name: [j.role, j.company].filter((x) => x.trim()).join(" at ") || "A job", dates: j.dates.trim(), styles: sides(j.dates).map(dateStyle).filter((s) => s !== null) }));
  const advice: string[] = [];
  for (const j of dated) {
    if (j.styles.includes("year")) advice.push(`${j.name} (${j.dates}) has no months: write them like "Feb 2025 – Jun 2025", so its length can be counted.`);
    else if (j.styles.includes("other")) advice.push(`${j.name} (${j.dates}) isn't written as a month and a year, like "Feb 2025 – Jun 2025".`);
  }
  const used = new Set(dated.flatMap((j) => j.styles).filter((s) => s === "short" || s === "long" || s === "numeric"));
  if (used.size > 1) advice.push('Your dates are written in more than one way. Pick one for every job, like "Feb 2025 – Jun 2025".');
  return advice;
}
