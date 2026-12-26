/**
 * The guided tour after setup: nine stops over example pages, then where your setup stands. This part is safe in the
 * browser: how many stops there are, what the tour is told about the parts you may leave for later, and how its end
 * says where each one stands. Keeping its place, starting and ending it are in src/setup/tour-state.ts.
 */
import type { BrowserId } from "@/apply/browsers";

/** Inbox, a job, Review, applying, Applications, Companies, adding a job, Activity and Settings. */
export const TOUR_STOPS = 9;
/** The stop after the last one: where your setup stands. */
export const TOUR_END = TOUR_STOPS;

export interface TourState {
  /** 0 to 8 for the stops, 9 for the end. */
  stop: number;
  startedAt: string;
  /** Started again from Settings: this one can be closed. The first tour, right after setup, can't be skipped. */
  replay: boolean;
  finishedAt: string | null;
}

/** The work the tour lets you switch on, and how often new jobs are looked for. */
export interface AutoChoice {
  collect: boolean;
  freshness: boolean;
  fit: boolean;
  draft: boolean;
  collectEveryHours: number;
}

/** What the tour knows about the parts you may leave for later, read each time its page is drawn. */
export interface TourFacts {
  browser: {
    ok: boolean;
    /** The browser forms open in, when there is one. */
    name: string | null;
    found: { id: BrowserId; name: string; byDefault: boolean }[];
    /** The one shown picked: the one you chose, else your default browser, else the first found. */
    pick: BrowserId | null;
  };
  email: {
    /** The address emails go out from, once sending is set up. */
    sending: string | null;
    /** The Gmail address read for replies, while it's connected. */
    reading: string | null;
    /** Whether your Google OAuth client is in place: connecting Gmail needs it. */
    client: boolean;
    /** Where that file goes. */
    clientFile: string;
    /** The name emails go out under: your CV's. */
    name: string;
  };
  auto: {
    /** Whether you chose already: on the tour, in Setup, or by switching some work on in Settings. */
    chosen: boolean;
    choice: AutoChoice;
    /** Whether work the tour doesn't list is on, like the Gmail check. */
    others: boolean;
    draftsPerDay: number;
    /** What a draft costs, as "about $0.05". */
    draftCost: string;
    /** What scoring or drafting still needs, while it's closed. */
    closed: { fit?: string; draft?: string };
  };
  pdf: boolean;
}

const every = (hours: number) => (hours === 24 ? "once a day" : hours === 1 ? "every hour" : `every ${hours} hours`);

/** "a, b and c", starting with a capital and ending with a period. */
function sentence(parts: string[]): string {
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

/** The work the app may do by itself, in a sentence. */
export function autoSummary({ choice: c, others }: Pick<TourFacts["auto"], "choice" | "others">): string {
  const parts = [c.collect && `looks for new jobs ${every(c.collectEveryHours)}`, c.freshness && "removes jobs that closed", c.fit && "scores new jobs", c.draft && "drafts the best ones"];
  const on = parts.filter((p) => typeof p === "string");
  if (on.length) return sentence(on);
  return others ? "Only the work you switched on in Settings runs by itself." : "Nothing runs by itself: you start each task.";
}

/** How email is set up, in a sentence, or null while neither half is. */
export function emailSummary(e: Pick<TourFacts["email"], "sending" | "reading">): string | null {
  const on = [e.sending && `emails go out from ${e.sending}`, e.reading && "replies are spotted in Gmail"].filter((p) => typeof p === "string");
  return on.length ? sentence(on) : null;
}

export interface EndRow {
  /** The setup step that sets it up. */
  step: "browser" | "auto" | "email" | "pdf";
  title: string;
  done: boolean;
  detail: string;
}

/** The end's list: each part you could leave for later, and where it stands. The PDF maker only when it's missing. */
export function endRows(f: TourFacts): EndRow[] {
  const email = emailSummary(f.email);
  const rows: EndRow[] = [
    { step: "browser", title: "Form-filling browser", done: f.browser.ok, detail: f.browser.ok ? `The app fills forms in ${f.browser.name}.` : "Left for later. Filling forms waits until then." },
    { step: "auto", title: "Automatic work", done: f.auto.chosen, detail: f.auto.chosen ? autoSummary(f.auto) : "Left for later. Nothing runs by itself until then." },
    { step: "email", title: "Email", done: !!email, detail: email ?? "Left for later. Sending and spotting replies wait until then." },
  ];
  if (!f.pdf) rows.push({ step: "pdf", title: "PDF maker", done: false, detail: "Left for later. Drafts wait until then." });
  return rows;
}
