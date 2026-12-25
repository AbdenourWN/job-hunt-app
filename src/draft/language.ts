/**
 * The language of what the app writes for you. A letter, its answers and the messages about that job follow the
 * posting's language when you said you can work in it, and are in English otherwise. Your CV stays as you wrote it.
 */
import type { Candidate } from "@/candidate/words";
import { postingLanguage, type CheckInput } from "@/checks/rules";
import { WRITABLE } from "@/lib/languages";

/** The letter's fixed words, which the app adds itself. */
interface LetterWords {
  about: (role: string) => string;
  closing: string;
}
const WORDS: Record<string, LetterWords> = {
  en: { about: (r) => `Application for ${r}`, closing: "Kind regards," },
  de: { about: (r) => `Bewerbung: ${r}`, closing: "Mit freundlichen Grüßen" },
  nl: { about: (r) => `Sollicitatie: ${r}`, closing: "Met vriendelijke groet," },
  fr: { about: (r) => `Candidature : ${r}`, closing: "Cordialement," },
  es: { about: (r) => `Candidatura: ${r}`, closing: "Un cordial saludo," },
  it: { about: (r) => `Candidatura: ${r}`, closing: "Cordiali saluti," },
  pt: { about: (r) => `Candidatura: ${r}`, closing: "Com os melhores cumprimentos," },
  sv: { about: (r) => `Ansökan: ${r}`, closing: "Med vänliga hälsningar," },
  da: { about: (r) => `Ansøgning: ${r}`, closing: "Med venlig hilsen," },
  no: { about: (r) => `Søknad: ${r}`, closing: "Med vennlig hilsen," },
  fi: { about: (r) => `Hakemus: ${r}`, closing: "Ystävällisin terveisin," },
  pl: { about: (r) => `Aplikacja: ${r}`, closing: "Z poważaniem," },
};

/** The fixed words in this language, English when the app has none. */
export const letterWords = (lang = "en"): LetterWords => WORDS[lang] ?? WORDS.en;

/** "German" for "de". */
export const languageName = (lang = "en"): string => WRITABLE[lang] ?? "English";

/** The language to write in for this job, by its code. */
export function writeIn(job: CheckInput, c: Candidate): string {
  if (c.writeIn === "english") return "en";
  const works = (code: string) => c.languages.some((l) => l.level === "work" && l.name === WRITABLE[code]);
  const found = postingLanguage(job)?.toLowerCase().slice(0, 2);
  const posting = found === "nb" ? "no" : found;
  if (posting && works(posting)) return posting;
  // Someone who doesn't speak English at all is never given an English letter for a posting whose language is unclear.
  if (!posting && c.languages.length && !c.languages.some((l) => l.name === "English")) return Object.keys(WRITABLE).find(works) ?? "en";
  return "en";
}

/** What a draft's request says about the language; nothing for English, the instructions' default. */
export function draftLanguage(lang = "en"): string[] {
  if (lang === "en") return [];
  const name = languageName(lang);
  return [
    `Write the letter (its greeting and paragraphs) and the answers, with their questions, in ${name}, as a native speaker writes a job application. The greeting follows ${name} custom for a hiring team or the named contact. The role, the company and the names of tools stay as the posting writes them. The length and the writing rules hold in ${name} too: the ${name} words for the banned ones are banned. For the keywords, when the CV names the same thing in English, write it as the CV does.`,
    ``,
  ];
}

/** What a request for messages says about the language. */
export function messageLanguage(lang = "en"): string[] {
  if (lang === "en") return [];
  const name = languageName(lang);
  return [
    `Write every text in ${name}, as a native speaker writes to someone they don't know at work, with the polite form of address unless the posting speaks to its readers informally. The fixed parts are in ${name} too: the greeting (still with the person's first name), the thanks and the sign-off ("${letterWords(lang).closing}"). The writing rules hold in ${name}: the ${name} words for the banned ones are banned.`,
    ``,
  ];
}
