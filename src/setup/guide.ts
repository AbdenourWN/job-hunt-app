/**
 * What setup says about the parts you can leave for later: why each matters, a step-by-step guide for what happens
 * outside the app, and what stays closed without it. Links and menu names checked 2026-12-24.
 */
import type { SetupStep } from "./state";
import type { OptionalStep } from "./wizard";

export interface GuideStep {
  text: string;
  link?: { href: string; label: string };
  /** A command or a value to copy. */
  code?: string;
}

export interface StepGuide {
  title: string;
  why: string;
  /** What to do outside the app, numbered, when there is anything. Several groups when there are several ways. */
  guides?: { title: string; steps: GuideStep[] }[];
  /** What stays closed in the app until this is set up. */
  opens?: string[];
}

/** Each part's name, as a closed button says it needs it. */
export const SHORT: Record<SetupStep, string> = {
  ai: "Your AI",
  profile: "Your resume",
  places: "Jobs you want",
  search: "Jobs you want",
  browser: "Apply browser",
  email: "Email",
  pdf: "PDF maker",
  auto: "Automatic",
};

export const GUIDE: Record<OptionalStep, StepGuide> = {
  browser: {
    title: "Pick the browser that fills forms",
    why: "The app fills application forms in a window of a Chromium-based browser with its own profile, and stops before Submit. You sign in to job sites in it once.",
    guides: [
      {
        title: "Set it up",
        steps: [
          { text: "If the list below is empty, install Brave, Chrome, Edge, Vivaldi or Opera. Firefox and Safari can't be driven." },
          { text: "Pick it below and press Save." },
          { text: "Press Open the apply browser and sign in to the job sites you use. It keeps those sign-ins apart from your everyday browsing." },
        ],
      },
    ],
    opens: ["Filling application forms", "Finding email addresses with Mailmeteor"],
  },
  email: {
    title: "Connect your email",
    why: "Two separate parts, each optional. Sending lets you email the people you found with one press and a confirm step. Reading lets the app spot confirmations and replies in Gmail, read-only.",
    guides: [
      {
        title: "Sending, with an app password (Gmail)",
        steps: [
          { text: "Turn on 2-Step Verification in your Google account.", link: { href: "https://myaccount.google.com/security", label: "Google account security" } },
          { text: "Make an app password, named Job Hunt.", link: { href: "https://myaccount.google.com/apppasswords", label: "App passwords" } },
          { text: "Paste it in Sending below with your address, press Check and save, then Send a test to myself." },
        ],
      },
      {
        title: "Reading Gmail (about 10 minutes, once)",
        steps: [
          { text: "Create a project in the Google Cloud console.", link: { href: "https://console.cloud.google.com/", label: "Google Cloud console" } },
          { text: "Turn on the Gmail API for it (APIs & Services, Library, Gmail API, Enable)." },
          { text: "In Google Auth Platform, Audience: choose External and add your own address under Test users." },
          { text: "In Google Auth Platform, Clients: Create client, type Desktop app." },
          { text: "Put its client ID and secret in private/google-oauth.json in this folder:", code: '{"clientId": "…", "clientSecret": "…"}' },
          { text: "Press Connect Gmail below and approve read-only access. While the project stays in testing, Google asks you to reconnect every 7 days." },
        ],
      },
    ],
    opens: ["Sending emails from the app (you can still copy them)", "Gmail checks for confirmations and replies"],
  },
  pdf: {
    title: "Get the PDF maker for drafts",
    why: "Drafts turn your tailored CV and cover letter into PDFs with Tectonic: one free program file, kept in this folder. Nothing is installed on your computer.",
    guides: [
      {
        title: "Get it",
        steps: [
          { text: "In the app's folder, in a terminal, run this. It downloads Tectonic (10 to 21 MB) from its official GitHub page and checks it's the right file:", code: "npm run get-tectonic" },
          { text: "Press Check again below." },
        ],
      },
    ],
    opens: ["Drafts: the tailored CV and cover letter PDFs"],
  },
  auto: {
    title: "Decide what may run by itself",
    why: "Everything starts off: collects, Gmail checks, scores and drafts run only when you press their buttons. Switch on what you'd like the app to do on its own while it runs. You can change this any time in Settings.",
  },
};

/** The features as the menu and setup name them. */
export const FEATURE_LABELS = {
  collect: "Collecting jobs",
  fit: "Scoring jobs",
  draft: "Drafts (CV and cover letter)",
  fill: "Filling application forms",
  contacts: "Finding people to write to",
  findEmail: "Finding email addresses",
  messages: "Writing messages",
  companies: "Companies",
  resume: "Resume import",
  mailCheck: "Gmail checks",
  send: "Sending emails",
} as const;
