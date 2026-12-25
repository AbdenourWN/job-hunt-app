/**
 * The free checks: deal-breakers and flags found by rules, before any Claude request. Only clear wording
 * counts: a sentence that is unclear, or softened ("German is a plus"), is left for Claude to judge.
 * Each result keeps the words that triggered it, so you can see why. What counts as a deal-breaker follows your
 * answers under "What you want": your levels, your languages, and whether you need a visa sponsored.
 */
import { wantsSenior, type Candidate } from "@/candidate/words";
import type { CheckResult, JobDetails, WorkMode } from "@/db/schema";
import { countriesIn, countriesMentioned, countryName, isYourPlace, namesEurope, placeOf, type Places } from "@/lib/places";

export interface CheckInput {
  title: string;
  location: string | null;
  countries: string[];
  cities?: string[];
  workMode: WorkMode | null;
  seniority: string | null;
  description: string | null;
  details: JobDetails;
}

const drop = (rule: string, label: string, evidence: string | null): CheckResult => ({ rule, effect: "drop", label, evidence });
const flag = (rule: string, label: string, evidence: string | null): CheckResult => ({ rule, effect: "flag", label, evidence });

// ---------------------------------------------------------------- the title and the place (no fetch needed)

const JUNIOR = /\b(junior|jr|graduate|grad|entry|trainee|new grad|early career)\b/i;
const SENIOR = /\b(senior|sr|lead|principal|staff|head of|director|manager|vp|vice president|chief|architect)\b/i;
// Clear entry-level wording only: "Data Entry Clerk" is a job, not a level.
const ENTRY_ONLY = /\b(junior|jr|trainee|entry[- ]level|new grad|graduate (programme|program|scheme))\b/i;
const INTERN = /\b(intern|interns|internship|werkstudent(in)?|working student|praktikum|praktikant(in)?|stagiaire|thesis|apprentice(ship)?|ausbildung|summer student|co-?op)\b/i;

/** A title without the words of your own titles in it: for a "Staff Nurse" or an "Account Manager", those words aren't a rank. */
function besidesYours(title: string, c: Candidate): string {
  return c.titles.reduce((t, mine) => t.replace(new RegExp(`(?<![\\p{L}\\d])${mine.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "giu"), " "), title);
}

/** Levels you didn't pick, when the title says one clearly. With no level picked, every level stays. */
export function titleChecks(job: CheckInput, c: Candidate): CheckResult[] {
  const results: CheckResult[] = [];
  if (!c.levels.length) return results;
  const title = besidesYours(job.title, c);
  if (!wantsSenior(c)) {
    if (SENIOR.test(title) && !JUNIOR.test(title)) results.push(drop("senior", "Senior title", job.title));
    else if (/^(director|executive)$/i.test(job.seniority ?? "")) results.push(drop("senior", "Senior role", `Seniority: ${job.seniority}`));
  } else if (!c.levels.some((l) => l === "junior" || l === "middle") && ENTRY_ONLY.test(title) && !SENIOR.test(title)) {
    results.push(drop("junior", "Entry-level title", job.title));
  }
  if (c.levels.includes("intern")) return results;
  if (INTERN.test(job.title) || /^internship$/i.test(job.seniority ?? "")) results.push(drop("internship", "Internship", INTERN.test(job.title) ? job.title : `Seniority: ${job.seniority}`));
  return results;
}

/**
 * Outside your places (your location lists that are on): an on-site or hybrid job elsewhere, a remote job when
 * no list counts remote jobs, or a remote job that can only be done from another country (listed only there, or
 * the source says so: "Fully remote within South Africa only").
 */
export function placeCheck(job: CheckInput, places: Places): CheckResult | null {
  const place = placeOf(job, places);
  const countries = job.countries.length ? job.countries : countriesIn(job.location);
  const all = countries.map(countryName).join(", ");
  const where = job.location ?? all;
  if (place === "out") return drop("place", "Outside your places", where);
  // The label names a few; the evidence, all of them.
  if (place === "remote-elsewhere") return drop("place", `Remote, only from ${fewCountries(countries)}`, job.location ? `${job.location} (${all})` : all);
  const note = job.workMode === "remote" ? job.details.remoteNote : undefined;
  if (note) {
    const named = countriesMentioned(note);
    if (named.length && !named.some((c) => isYourPlace(c, places)) && !namesEurope(note)) return drop("place", `Remote, only from ${fewCountries(named)}`, note);
    return flag("place", "Remote with a limit", note);
  }
  return null;
}

/** Up to three country names, then how many more: a label stays short. */
export function fewCountries(codes: string[]): string {
  const names = codes.map(countryName);
  return names.length <= 4 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

// The posting's own line saying where the work is done: "Location: On-site in Berlin, Germany", "Work model: hybrid".
const WORK_PLACE = /\b(?:location|work(?:ing)?\s+(?:mode|model|arrangement|setup)|arbeitsort|standort|einsatzort)\b[\s:*_-]*(on-?site|in[- ]office|office[- ]based|hybrid)\b[^\n.;]{0,60}/i;

/**
 * A job the source calls remote whose posting says on-site or hybrid (job sites label some wrongly): a flag, so you
 * and the fit check see it. When that line names only countries outside your places, the job is dropped.
 */
export function postingPlaceCheck(job: CheckInput, places: Places): CheckResult | null {
  if (job.workMode !== "remote" || !job.description) return null;
  const m = WORK_PLACE.exec(job.description.replace(/[*_]+/g, ""));
  if (!m || /\bremote\b/i.test(m[0])) return null;
  const said = m[0].replace(/\s+/g, " ").trim();
  const named = countriesMentioned(said);
  if (named.length && !named.some((c) => isYourPlace(c, places))) return drop("place", "On-site outside your places", said);
  return flag("work-mode", /hybrid/i.test(m[1]) ? "Posting says hybrid, not remote" : "Posting says on-site, not remote", said);
}

// ---------------------------------------------------------------- the posting text

/** The posting in sentences: lines, then sentences inside long lines. */
export function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?;])\s+(?=[A-Z])/))
    .map((s) => s.replace(/^[-*•\s]+/, "").trim())
    .filter((s) => s.length > 2);
}

// Languages as postings name them: English names (case-sensitive, so the verb "polish" isn't Polish) and native forms.
const LANGUAGE_WORDS: Record<string, string> = {
  German: "German", Deutsch: "German", Dutch: "Dutch", Flemish: "Dutch", Nederlands: "Dutch", Swedish: "Swedish", Svenska: "Swedish",
  Norwegian: "Norwegian", Norsk: "Norwegian", Danish: "Danish", Dansk: "Danish", Finnish: "Finnish", Icelandic: "Icelandic",
  Polish: "Polish", Czech: "Czech", Slovak: "Slovak", Hungarian: "Hungarian", Romanian: "Romanian", Bulgarian: "Bulgarian",
  Greek: "Greek", Italian: "Italian", Italiano: "Italian", Spanish: "Spanish", Español: "Spanish", Castellano: "Spanish",
  Portuguese: "Portuguese", Português: "Portuguese", Estonian: "Estonian", Latvian: "Latvian", Lithuanian: "Lithuanian",
  Croatian: "Croatian", Slovenian: "Slovenian", Serbian: "Serbian", Turkish: "Turkish", Hebrew: "Hebrew", Japanese: "Japanese",
  Mandarin: "Chinese", Chinese: "Chinese", Cantonese: "Chinese", Korean: "Korean", Russian: "Russian", Ukrainian: "Ukrainian",
  Hindi: "Hindi", Luxembourgish: "Luxembourgish", Catalan: "Catalan", Persian: "Persian", Farsi: "Persian", Urdu: "Urdu",
  English: "English", Arabic: "Arabic", French: "French", Français: "French", Francais: "French", français: "French",
};
const LANGUAGE_NAME = new RegExp(`(?<![\\p{L}\\d])(${Object.keys(LANGUAGE_WORDS).join("|")})(?![\\p{L}\\d])`, "gu");
// "German or Dutch": either one will do.
const EITHER = new RegExp(`(?<![\\p{L}\\d])(${Object.keys(LANGUAGE_WORDS).join("|")})\\s*(?:/|(?:or|and/or|oder|und/oder|of|en/of)\\s)\\s*(${Object.keys(LANGUAGE_WORDS).join("|")})(?![\\p{L}\\d])`, "gu");
// German and Dutch postings often say it in their own words.
const NATIVE_REQUIREMENT: [RegExp, string][] = [
  [/\bDeutschkenntnisse\b|\b(fließend|fliessend|verhandlungssicher\w*|sehr gut\w*|gut\w*)\s+(Deutsch|deutsche)\b/i, "German"],
  [/\b(vloeiend|uitstekend\w*|goede?)\s+(Nederlands|beheersing van de Nederlandse)/i, "Dutch"],
];
const LANGUAGE_CONTEXT = /\b(fluent|fluency|native|mother tongue|speak|speaks|speaking|spoken|written|verbal|language|languages|proficien\w*|c1|c2|b2|level|skills|knowledge|command)\b/i;
const REQUIRED = /\b(fluent|fluently|fluency|native|mother tongue|c1|c2|required|requirement|requires|must|mandatory|essential|necessary|need|needed|excellent|strong|business|professional|proficien\w*)\b/i;
// Also in German, Dutch and Spanish postings: "von Vorteil", "wünschenswert", "is een pré", "se valorará".
const SOFTENED =
  /\b(plus|nice[- ]to[- ]have|advantage\w*|bonus|preferred|preferably|preferable|desirable|desired|beneficial|benefit|asset|ideally|welcome|helpful|appreciated|optional|not (required|necessary|mandatory|needed)|would be (great|good|nice)|von vorteil|wünschenswert|erwünscht|idealerweise|wäre schön|ein plus|pluspunt\w*|bij voorkeur|mooi meegenomen|geen vereiste|niet vereist|valorable|se valorará|deseable|no (es )?imprescindible)\b|\bpré(?![\p{L}])/iu;
// Around one language's name, words that say it isn't needed after all: "no Dutch required", "you don't need to
// speak German", "Dutch is not required", "German and/or English", "French, German or other languages", and German
// courses offered as a perk. When in doubt the job stays: the fit check reads the posting too.
const NOT_NEEDED_BEFORE = /(\b(no|zero)\s+(\w+\s+){0,3}|\b(don'?t|do not|doesn'?t|does not|won'?t|will not|not)\s+(need|have|require[sd]?)\b(\s+\w+){0,3}\s+|\b(no|without( the)?) need (to|for)\b(\s+\w+){0,2}\s+|\bEnglish\s+(and\/or|or)\s+)$/i;
const NOT_NEEDED_AFTER = /^(\W{0,3}(\w+\s+){0,2}(is\s+|are\s+)?(not|isn'?t|aren'?t|never)\s+(a\s+)?(required|requirement|necessary|needed|mandatory|must|essential|prerequisite)|([\s,-]+\w+){0,2}[\s,]+(skills\s+)?(and\/or|or)\s+(English|other languages?)\b)/i;
const PERK = /\b(courses?|lessons?|classes|tuition|learn(ing)?|help you (build|learn|improve)|improve your)\b/i;
const notNeeded = (s: string, at: number, length: number) =>
  NOT_NEEDED_BEFORE.test(s.slice(Math.max(0, at - 50), at)) || NOT_NEEDED_AFTER.test(s.slice(at + length, at + length + 50)) || PERK.test(s.slice(Math.max(0, at - 50), at + length + 50));
// "Deutsch- oder Englischkenntnisse", "Nederlands of Engels": either will do.
const EITHER_NATIVE = /\b(Deutsch\w*-?|deutsche)\s+(oder|und\/oder)\s+Engl|\bEnglisch\w*-?\s+(oder|und\/oder)\s+Deutsch|\bNederlands\w*\s+(of|en\/of)\s+Engels|\bEngels\w*\s+(of|en\/of)\s+Nederlands/i;
// Words that ask for a high level: past what "some" of a language covers.
const HIGH_LEVEL = /\b(fluent|fluency|native|mother tongue|c1|c2|professional|business|excellent|courant|bilingual|bilingue|proficien\w*)\b/i;

/** The languages a posting may be written in, by code. One you don't speak drops it, and freehire leaves those out of its searches too. */
export const POSTING_LANGUAGES: Record<string, string> = {
  de: "German", nl: "Dutch", sv: "Swedish", no: "Norwegian", nb: "Norwegian", da: "Danish", fi: "Finnish", pl: "Polish", cs: "Czech",
  it: "Italian", es: "Spanish", pt: "Portuguese", hu: "Hungarian", ro: "Romanian", el: "Greek", et: "Estonian", tr: "Turkish",
  en: "English", fr: "French", ar: "Arabic",
};
/** The codes of the posting languages you don't speak at all. */
export const unspokenPostings = (c: Candidate) => Object.keys(POSTING_LANGUAGES).filter((code) => !c.languages.some((l) => l.name === POSTING_LANGUAGES[code]));
// Frequent small words, to tell the language of postings whose source doesn't say (LinkedIn's).
const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "you", "with", "for", "our", "will", "are", "your", "to"],
  de: ["und", "der", "die", "das", "wir", "mit", "für", "sie", "ist", "bei"],
  nl: ["en", "het", "een", "van", "wij", "je", "voor", "met", "zijn", "jouw"],
  fr: ["le", "les", "et", "des", "vous", "pour", "nous", "une", "dans", "est"],
  es: ["y", "el", "la", "los", "con", "para", "una", "del", "las", "en"],
  it: ["e", "il", "la", "di", "per", "con", "che", "una", "della", "del"],
  pt: ["e", "o", "a", "de", "para", "com", "uma", "os", "do", "da"],
  sv: ["och", "att", "som", "för", "med", "är", "vi", "på", "du", "en"],
  pl: ["i", "w", "z", "na", "do", "się", "jest", "oraz", "dla", "nie"],
};

/** The posting's language: what the source says, or else the language whose small words are most frequent. */
export function postingLanguage(job: CheckInput): string | null {
  if (job.details.postingLanguage) return job.details.postingLanguage;
  const words = (job.description ?? "").toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 40) return null;
  let best: [string, number] = ["en", 0];
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const hits = words.filter((w) => list.includes(w)).length;
    if (hits > best[1]) best = [lang, hits];
  }
  return best[1] / words.length > 0.08 ? best[0] : null;
}

// Equal-opportunity wording mentions citizenship without requiring it.
const NOT_A_REQUIREMENT = /\b(regardless|irrespective|without regard|regard to|discriminat\w*|equal (opportunit\w*|employment)|all nationalities|any nationality|diversity|diverse|protected)\b/i;
const CLEARANCE = /\b(security clearance|sc clearance|dv clearance|bpss|nppv|clearance (is )?required|(eligible|able) to obtain (a )?(security )?clearance|active clearance|top secret)\b/i;
const NATIONALS = /\b(citizens?|citizenship|nationals?|nationality|passport holders?|permanent residen(t|ts|cy)|green card)\b/i;
const NATIONALS_REQUIRED = /\b(only|must|required|requirement|requires|exclusively|need|needed|mandatory|eligible)\b/i;
const NATIONALISATION = /\b(emirati[sz]ation|saudi[sz]ation|qatari[sz]ation|omani[sz]ation|emiratis? only|uae nationals?|qatari nationals?|saudi nationals?)\b/i;
const MENTIONS_PERMIT = /\b(work permit|visa|sponsor\w*|right to work)\b/i;

const NO_SPONSOR = [
  /\b(unable|not able|cannot|can ?not|can't|won't|will not|do not|don't|does not|doesn't|are not able|not in a position|no longer)( to)? (offer |provide |support |consider )?(visa |work permit |immigration )?sponsor\w*/i,
  /\bno (visa |work permit |immigration )?sponsorship\b/i,
  /\bsponsorship (is )?(not|un)(available|provided|offered|possible)\b/i,
  /\bwithout (the need for |requiring |needing )?(current or future |visa |work permit |employer )?sponsorship\b/i,
  /\b(must|need to|should|required to) (already )?(have|hold|possess) (the |a |an )?(full |existing |current |valid |unrestricted |legal )*(right to work|work(ing)? (permit|authori[sz]ation|visa)|eligibility to work)/i,
  /\b(must|need to|should) be (legally )?(authori[sz]ed|eligible|entitled|permitted) to work in\b/i,
  /\b(valid )?(right to work|work permit) (in [\w ]+ )?(is )?(required|essential|mandatory)\b/i,
  /\b(not|no) (offer\w* |provid\w* )?(relocation (or|and) )?visa (support|assistance)\b/i,
  // "You must be an EU citizen or hold a valid work permit": a permit already held, not one sponsored.
  /\bmust\b.{0,60}\b(hold|have|possess) (a |an |the )?(valid |current )?(work|residence) permit\b/i,
  /\b(citizens?|nationals?|passport)\b.{0,40}\bor\b.{0,30}\b(work permit|right to work|work authori[sz]ation|residence permit)\b/i,
];
const SPONSORS = /\b((visa|work permit|immigration) (sponsorship|support|assistance)( is)? (available|provided|offered|possible)|we (can |will |do )?(offer |provide )?(visa |work permit )?sponsorship|sponsorship (is )?available|(offer|provide)\w* (visa )?sponsorship|relocation (support|package|assistance|budget))\b/i;
const CLOSED = /\b(no longer accepting applications|this (job|position|vacancy|role|posting) (is no longer (available|open)|has (been )?(filled|closed|expired))|applications? (are |is )?(now )?closed|position (has been )?filled)\b/i;

/** The sentence as evidence; a long one is cut around the words that matched (at `index`). */
const short = (s: string, index = 0) => {
  if (s.length <= 300) return s;
  const from = Math.max(0, index - 120);
  return `${from > 0 ? "..." : ""}${s.slice(from, from + 300)}...`;
};

export function textChecks(job: CheckInput, c: Candidate): CheckResult[] {
  const speaks = new Map(c.languages.map((l) => [l.name as string, l.level]));
  const results: CheckResult[] = [];
  const text = [job.description ?? "", ...(job.details.requirements ?? []).map((r) => `${r.text}${r.priority === "required" ? " (required)" : ""}`)].join("\n");
  const lines = sentences(text);
  const once = new Set<string>();
  const add = (r: CheckResult) => {
    if (once.has(r.label)) return;
    once.add(r.label);
    results.push(r);
  };

  let refusesSponsor: string | null = null;
  let sponsors: string | null = null;
  for (const s of lines) {
    // A language you don't speak, clearly required: the words around its name must say so ("German company" doesn't).
    // One you speak some of, asked at a high level, is a gap, not a deal-breaker.
    if (!SOFTENED.test(s)) {
      // One of two languages will do, and you work in one of them: neither is missing.
      const either = [...s.matchAll(EITHER)].map((m) => [LANGUAGE_WORDS[m[1]], LANGUAGE_WORDS[m[2]]]).filter((pair) => pair.some((l) => speaks.get(l) === "work")).flat();
      for (const m of s.matchAll(LANGUAGE_NAME)) {
        const language = LANGUAGE_WORDS[m[1]];
        const level = speaks.get(language);
        if (level === "work" || either.includes(language)) continue;
        const near = s.slice(Math.max(0, m.index - 50), m.index + m[0].length + 50);
        if (!LANGUAGE_CONTEXT.test(near) || notNeeded(s, m.index, m[0].length)) continue;
        if (level === "some") {
          if (HIGH_LEVEL.test(near)) add(flag("language-level", `${language} at a professional level`, short(s, m.index)));
        } else if (REQUIRED.test(near)) add(drop("language", `Requires ${language}`, short(s, m.index)));
      }
      for (const [pattern, language] of NATIVE_REQUIREMENT) {
        const m = pattern.exec(s);
        const level = speaks.get(language);
        if (!m || level === "work" || (EITHER_NATIVE.test(s) && speaks.has("English"))) continue;
        add(level === "some" ? flag("language-level", `${language} at a professional level`, short(s, m.index)) : drop("language", `Requires ${language}`, short(s, m.index)));
      }
    }

    // Citizenship, residency or a clearance: someone who may already work there might well have it, so it's only a flag then.
    if (!NOT_A_REQUIREMENT.test(s)) {
      const result = c.sponsor === "yes" ? drop : flag;
      if (CLEARANCE.test(s)) add(result("citizenship", "Security clearance", short(s)));
      else if (NATIONALISATION.test(s)) add(result("citizenship", "Nationals only", short(s)));
      else if (NATIONALS.test(s) && NATIONALS_REQUIRED.test(s) && !MENTIONS_PERMIT.test(s)) add(result("citizenship", "Citizenship or residency required", short(s)));
    }

    if (!refusesSponsor && NO_SPONSOR.some((p) => p.test(s))) refusesSponsor = s;
    else if (!sponsors && SPONSORS.test(s)) sponsors = s;
    if (CLOSED.test(s)) add(drop("closed", "Closed", short(s)));
  }

  if (c.sponsor === "no") {
    // Nothing to sponsor: what the posting says about visas doesn't matter to you.
  } else if (refusesSponsor) {
    if (job.workMode === "remote") add(flag("sponsorship", "Remote, but needs an existing right to work", short(refusesSponsor)));
    else add((c.sponsor === "yes" ? drop : flag)("sponsorship", "Won't sponsor a visa", short(refusesSponsor)));
  } else if (sponsors) add(flag("sponsorship", "Mentions visa sponsorship or relocation", short(sponsors)));

  // Written in a language you don't speak: such a posting almost always expects it.
  const lang = postingLanguage(job);
  if (lang && POSTING_LANGUAGES[lang] && !speaks.has(POSTING_LANGUAGES[lang])) {
    // The opening lines of the posting, so you can see the language for yourself.
    const opening = sentences(job.description ?? "").slice(0, 3).join(" ");
    add(drop("posting-language", `Posting written in ${POSTING_LANGUAGES[lang]}`, opening ? short(opening) : null));
  }
  return results;
}
