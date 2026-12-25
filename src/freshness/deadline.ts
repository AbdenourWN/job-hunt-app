/**
 * The application deadline a posting states ("Closing Date: 16 November 2026", "Sista ansökningsdag: 2026-12-01"),
 * read by the code: only after words that announce a deadline, and only a date it can read whole. A day and month
 * without a year take the first such day on or after the posting date. Null when the posting states none.
 */

const MONTHS: Record<string, number> = {};
const NAMES = [
  ["january", "jan", "januar", "januari", "janvier", "enero", "jänner"],
  ["february", "feb", "februar", "februari", "février", "fevrier", "febrero"],
  ["march", "mar", "märz", "maerz", "maart", "mars", "marzo"],
  ["april", "apr", "avril", "abril"],
  ["may", "mai", "mei", "maj", "mayo"],
  ["june", "jun", "juni", "juin", "junio"],
  ["july", "jul", "juli", "juillet", "julio"],
  ["august", "aug", "augusti", "augustus", "août", "aout", "agosto"],
  ["september", "sep", "sept", "septembre", "septiembre"],
  ["october", "oct", "oktober", "okt", "octobre", "octubre"],
  ["november", "nov", "novembre", "noviembre"],
  ["december", "dec", "dezember", "dez", "décembre", "decembre", "diciembre"],
];
NAMES.forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));
const MONTH = `(${Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|")})\\.?`;

// Words that announce the deadline, then up to a few filler words ("is", "on", ":").
const LEAD =
  /\b(application deadline|deadline for (?:applications|applying)|deadline to apply|closing date(?: for applications)?|applications? (?:close|closes|closing)(?: on)?|apply (?:by|before|until|no later than)|last day to apply|deadline|bewerbungsfrist|bewerbungsschluss|bewerbung bis(?: zum)?|sista ansökningsdag|sök senast|ansök senast|uiterlijk|reageer (?:vóór|voor|uiterlijk)|solliciteer (?:vóór|voor|uiterlijk)|fecha l[ií]mite(?: de (?:inscripción|solicitud))?|date limite(?: de candidature)?)\b/gi;
// "deadline" alone is a common word ("tight deadlines"): it counts only when a date follows at once.
const BARE = /^deadline$/i;
const FILLER = /^[\s:–—\-]*(?:(?:is|on|the|am|den|zum|op|le|el|de|:)\s+)*/i;

const DATES: { re: RegExp; read: (m: RegExpExecArray) => { y: number | null; m: number; d: number } }[] = [
  // 2026-11-30
  { re: /^(\d{4})-(\d{1,2})-(\d{1,2})\b/, read: (m) => ({ y: +m[1], m: +m[2], d: +m[3] }) },
  // 30.11.2026, 30/11/2026, 30-11-2026 (day first, as in Europe)
  { re: /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/, read: (m) => ({ y: +m[3], m: +m[2], d: +m[1] }) },
  // 30 November 2026, 30. November, 30th of November
  { re: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th|e|er)?\\.?\\s+(?:of\\s+|de\\s+)?${MONTH}(?:\\s+(?:de\\s+)?(\\d{4}))?\\b`, "i"), read: (m) => ({ y: m[3] ? +m[3] : null, m: MONTHS[m[2].toLowerCase()], d: +m[1] }) },
  // November 30, 2026
  { re: new RegExp(`^${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "i"), read: (m) => ({ y: m[3] ? +m[3] : null, m: MONTHS[m[1].toLowerCase()], d: +m[2] }) },
];

function readDate(text: string, after: Date): Date | null {
  for (const { re, read } of DATES) {
    const m = re.exec(text);
    if (!m) continue;
    const { y, m: month, d } = read(m);
    if (!month || month > 12 || d < 1 || d > 31) return null;
    let year = y ?? after.getUTCFullYear();
    // The end of that day, so a deadline "today" isn't passed yet.
    let at = new Date(Date.UTC(year, month - 1, d, 23, 59, 59));
    if (at.getUTCDate() !== d) return null;
    if (y === null && at < after) at = new Date(Date.UTC(++year, month - 1, d, 23, 59, 59));
    return at;
  }
  return null;
}

export interface Deadline {
  at: Date;
  /** The words it was read from. */
  evidence: string;
}

/** The deadline the posting states, or null. `postedAt` places a date written without its year. */
export function postingDeadline(text: string | null, postedAt: Date): Deadline | null {
  if (!text) return null;
  for (const m of text.matchAll(LEAD)) {
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 60).replace(/[*_]/g, "");
    const filler = FILLER.exec(rest)?.[0] ?? "";
    if (BARE.test(m[1]) && !/^[\s]*[:–—-]/.test(rest) && !/^\s+(?:is|on)\s/i.test(rest)) continue;
    const at = readDate(rest.slice(filler.length), postedAt);
    if (at) return { at, evidence: `${m[0]}${rest}`.split("\n")[0].trim().slice(0, 80) };
  }
  return null;
}
