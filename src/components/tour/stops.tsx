/**
 * The tour's nine stops: the page each is on, what it says, and what it lights up.
 */
import type { ReactNode } from "react";

/** A part a stop lets you set up there and then, or leave for later. */
export type TourPart = "browser" | "email" | "auto";

export interface TourStop {
  /** The menu item shown open. */
  page: string;
  title: string;
  /** Its paragraphs. */
  text: ReactNode[];
  /** The parts lit up, by their data-tour names: on the example page first (the pop-up sits beside it), then in the menu. */
  spots: string[];
  part?: TourPart;
}

export const STOPS: TourStop[] = [
  {
    page: "/",
    title: "New jobs arrive here",
    text: [
      <>
        Press <b>Collect now</b> to look for jobs. Each one gets a score out of 100: the higher it is, the better it fits you.
      </>,
    ],
    spots: ["jobs", "collect"],
  },
  {
    page: "/",
    title: "Write your CV and letter",
    text: [
      <>
        This page shows why a job fits. <b>Draft this</b> writes a CV and cover letter for it, using only facts from your resume.
      </>,
    ],
    spots: ["draft"],
  },
  { page: "/review", title: "Read it before it goes out", text: ["Your finished CVs and letters wait here. Read them and change anything you like."], spots: ["previews"] },
  {
    page: "/review",
    title: "Let the app fill in the form",
    text: ["It opens the company's form and fills it in from your CV. You check it and press Submit yourself."],
    spots: ["apply"],
    part: "browser",
  },
  {
    page: "/applications",
    title: "Follow what you sent",
    text: ["Your sent applications are listed here. With your email connected, the app also spots replies."],
    spots: ["applications"],
    part: "email",
  },
  {
    page: "/companies",
    title: "Write to companies directly",
    text: ["Find companies you may like and people who work there. The app writes a message, and you decide if it goes out."],
    spots: ["companies", "find"],
  },
  {
    page: "/add",
    title: "Add a job you found",
    text: [
      "Paste its link and the app reads and scores it like the others.",
      <>
        Jobs that don&apos;t suit you go to <b>Dropped</b>, with the reason. You can bring any of them back.
      </>,
    ],
    spots: ["add", "nav-dropped"],
  },
  {
    page: "/activity",
    title: "See what the app is doing",
    text: [
      <>
        All its work is listed here, with what the AI cost. <b>Notifications</b> tells you when something new comes in.
      </>,
    ],
    spots: ["activity", "nav-notifications"],
    part: "auto",
  },
  {
    page: "/settings",
    title: "Change anything later",
    text: [
      <>
        Your resume, the jobs you want, your AI and the rest are all here. What you left for later is under <b>Setup</b>.
      </>,
    ],
    spots: ["settings-tabs", "nav-setup"],
  },
];
