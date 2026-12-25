/**
 * What to put in each field of a form, before any Claude request: your contact details and saved answers
 * (green), the draft's files, letter and answers (amber: Claude wrote them), and the fields that are always
 * yours (red: consents, diversity questions, records, ID numbers, passwords, salary without a saved answer).
 * What is left goes to Claude in one request.
 */
import type { FilledField } from "@/db/schema";
import type { Cv } from "@/profile/cv";

export type FieldKind = "text" | "email" | "tel" | "url" | "number" | "date" | "textarea" | "select" | "combobox" | "radio" | "checkbox" | "file" | "password";

/** A field as the page reader found it. `n` finds it again in the page. */
export interface FormField {
  n: string;
  kind: FieldKind;
  label: string;
  required: boolean;
  /** What it holds now. */
  value: string | null;
  /** The choices of a select, radio group, checkbox group or opened combobox. */
  options?: string[];
  multiple?: boolean;
  accept?: string;
  /**
   * A file field with no file input until you press it: SuccessFactors' "+", which opens a popup holding the
   * input. Filling it presses that "+" and nothing else (src/apply/form.ts).
   */
  opener?: boolean;
}

/** What to do with one field. A file is a path; a choice is an option's text, or several for a multiple choice. */
export interface Planned {
  value: string | string[] | null;
  colour: FilledField["colour"];
  note: string;
  savable?: boolean;
}

export interface FillContext {
  cv: Cv;
  answers: { question: string; answer: string }[];
  /** The draft's letter as text, and its form answers. */
  letter: string;
  draftAnswers: { question: string; answer: string }[];
  files: { cv: string | null; letter: string | null };
}

const STOP = new Set("a an and are as at be by can could do does for from have how i if in is it of on or our please the this to us we what when where which who will with would you your yours".split(" "));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim();

/** How alike two questions are: the share of their content words they have in common (0 to 1). */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / new Set([...x, ...y]).size;
}

/** The saved answer to the question most like this label, when alike enough (at least half their words, two of them). */
export function bestAnswer(label: string, answers: { question: string; answer: string }[]): { question: string; answer: string } | null {
  let best: { question: string; answer: string } | null = null;
  let score = 0;
  for (const a of answers) {
    const s = similarity(label, a.question);
    const shared = [...words(label)].filter((w) => words(a.question).has(w)).length;
    if (s > score && (s >= 0.5 && shared >= 2)) {
      best = a;
      score = s;
    }
  }
  return best;
}

/** The option a text answer names: "Yes, I will need visa sponsorship." picks "Yes". Null when none clearly does. */
export function optionFor(answer: string, options: string[]): string | null {
  const a = norm(answer);
  const exact = options.find((o) => norm(o) === a);
  if (exact) return exact;
  // The longest option the answer starts with, so "Yes, but…" doesn't pick a bare "Y".
  const starts = options.filter((o) => norm(o) && (a === norm(o) || a.startsWith(`${norm(o)} `))).sort((x, y) => y.length - x.length);
  return starts[0] ?? null;
}

// Fields that are always yours: the app never fills them, whatever it knows.
const USER_ONLY: [RegExp, string][] = [
  [/\b(agree|consent|acknowledge|certify|attest|declare|confirm that|privacy (policy|notice)|terms|gdpr|data (processing|protection))\b/i, "A consent or statement: yours to read and tick"],
  [/\b(gender|sex|pronouns?|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|disabled|sexual orientation|transgender|lgbt\w*)\b/i, "A diversity question: yours to answer, or skip"],
  [/\b(criminal|conviction|convicted|felony|offen[cs]e)\b/i, "A record question: yours to answer"],
  [/\b(social security|ssn|national insurance|passport (number|no)|id (number|no)|identity (card|number)|iban|bank|tax (id|number)|date of birth|birth ?date)\b/i, "An ID, bank or birth detail: yours to type"],
  [/\b(signature|sign here|e-?sign)\b/i, "A signature: yours"],
  [/\b(newsletter|marketing|future (jobs?|opportunit\w*|openings|roles)|talent (pool|community|network)|keep me (informed|updated)|stay in touch|contact me about)\b/i, "An opt-in: yours to choose"],
];
const SALARY = /\b(salary|compensation|pay (expectation|range)|expected (pay|rate)|rate expectation|desired pay)\b/i;

interface Slot {
  label: RegExp;
  value: (c: FillContext, saved: (q: RegExp) => string | null) => string | null;
  note: string;
}
const link = (c: FillContext, name: RegExp) => c.cv.contact.links.find((l) => name.test(l.label) || name.test(l.url))?.url ?? null;

/**
 * A field that can hold a contact detail: named like one, in a short label ("GitHub URL", "Please leave your GitHub
 * link if you have one", which some forms ask in a text box), or typed as a link, email or phone. Not a question
 * that only mentions one: "Share a project you're proud of. Could be a GitHub project…" is no place for your
 * GitHub address.
 */
const CONTACT_LABEL_CHARS = 80;
const contactField = (f: FormField) => f.label.length <= CONTACT_LABEL_CHARS || ["url", "email", "tel"].includes(f.kind);

// Your contact details: the saved answer first (it says how you want it written), then your CV file.
const SLOTS: Slot[] = [
  { label: /^(legal |preferred )?first name$|^given name|^forename|^first$/i, value: (_, s) => s(/^first name$/i), note: "Your saved first name" },
  { label: /^(legal )?(last|family) name$|^surname$|^last$/i, value: (_, s) => s(/^last name$/i), note: "Your saved last name" },
  {
    label: /^(full |your |legal )?name$|^full name|^candidate name/i,
    value: (c, s) => (s(/^first name$/i) && s(/^last name$/i) ? `${s(/^first name$/i)} ${s(/^last name$/i)}` : c.cv.name),
    note: "Your name",
  },
  { label: /e-?mail/i, value: (c, s) => s(/^e-?mail/i) ?? c.cv.contact.email, note: "Your email" },
  { label: /\b(phone|mobile|telephone|cell)\b/i, value: (c, s) => s(/^phone/i) ?? c.cv.contact.phone, note: "Your phone" },
  { label: /linkedin/i, value: (c, s) => s(/linkedin/i) ?? link(c, /linkedin/i), note: "Your LinkedIn" },
  { label: /github/i, value: (c, s) => s(/github/i) ?? link(c, /github/i), note: "Your GitHub" },
  { label: /\b(website|portfolio|personal (site|url|page)|blog)\b/i, value: (c, s) => s(/portfolio|website/i) ?? link(c, /portfolio|website/i), note: "Your website" },
  { label: /^(current )?city$|^city of residence|^town$/i, value: (_, s) => s(/^city$/i), note: "Your saved city" },
  { label: /^(current )?country( of residence)?$/i, value: (_, s) => s(/^country$/i), note: "Your saved country" },
  {
    label: /^(current )?location( \(city\))?$|^where are you (currently )?(based|located)|^address$|^current address/i,
    value: (c, s) => s(/currently based/i) ?? c.cv.contact.location,
    note: "Where you're based",
  },
];

/** The plan for every field, and the ones left for Claude. Fields already holding a value are left as they are. */
export function planFill(fields: FormField[], c: FillContext): { planned: Map<string, Planned>; leftovers: FormField[] } {
  const planned = new Map<string, Planned>();
  const leftovers: FormField[] = [];
  const saved = (q: RegExp) => c.answers.find((a) => q.test(a.question))?.answer ?? null;
  const files = fields.filter((f) => f.kind === "file");
  const namedCv = files.some((f) => /\b(resume|résumé|cv|curriculum)\b/i.test(f.label));

  for (const f of fields) {
    const set = (p: Planned) => planned.set(f.n, p);
    if (f.kind === "password") {
      set({ value: null, colour: "red", note: "A password: sign in or create the account yourself" });
      continue;
    }
    if (f.kind === "file") {
      const isLetter = /\b(cover|letter|motivation)\b/i.test(f.label);
      const isCv = /\b(resume|résumé|cv|curriculum)\b/i.test(f.label) || (!namedCv && !isLetter && f === files[0]);
      const file = isLetter ? c.files.letter : isCv ? c.files.cv : null;
      set(file ? { value: file, colour: "green", note: isLetter ? "The draft's letter PDF" : "The draft's CV PDF" } : { value: null, colour: "red", note: "Choose the file yourself" });
      continue;
    }
    const only = USER_ONLY.find(([re]) => re.test(f.label));
    if (only) {
      set({ value: null, colour: "red", note: only[1] });
      continue;
    }
    if (f.value && f.kind !== "checkbox") {
      set({ value: f.value, colour: "green", note: "Already filled on the page" });
      continue;
    }

    const slot = contactField(f) ? SLOTS.find((s) => s.label.test(f.label)) : undefined;
    const slotValue = slot?.value(c, saved) ?? null;
    if (slot && slotValue && f.kind !== "checkbox") {
      // A choice takes the option that names it ("Portugal"); a combobox gets it typed and picked from its list.
      const value = f.options?.length ? optionFor(slotValue, f.options) : slotValue;
      if (value) {
        set({ value, colour: "green", note: slot.note });
        continue;
      }
    }

    if (f.kind === "textarea" && /\b(cover letter|motivation(al)? letter|letter of motivation)\b/i.test(f.label)) {
      set({ value: c.letter, colour: "amber", note: "The draft's letter: read it" });
      continue;
    }

    const answer = bestAnswer(f.label, c.answers);
    if (answer) {
      if (f.options?.length) {
        const option = optionFor(answer.answer, f.options);
        if (option) {
          set({ value: option, colour: "green", note: `Your saved answer to “${answer.question}”` });
          continue;
        }
      } else if (f.kind !== "checkbox") {
        set({ value: answer.answer, colour: "green", note: `Your saved answer to “${answer.question}”` });
        continue;
      }
    }
    if (SALARY.test(f.label)) {
      set({ value: null, colour: "red", note: "Salary: yours to decide (save an answer to have it filled)" });
      continue;
    }
    const fromDraft = f.kind === "textarea" ? bestAnswer(f.label, c.draftAnswers) : null;
    if (fromDraft) {
      set({ value: fromDraft.answer, colour: "amber", note: "The draft's answer: read it", savable: true });
      continue;
    }
    leftovers.push(f);
  }
  return { planned, leftovers };
}
