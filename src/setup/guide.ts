/**
 * What the setup wizard says at each step: its title, why it matters, a step-by-step guide for what happens outside
 * the app, and, for an optional step, what closes if you skip it. Links and menu names checked 2026-12-24.
 */
import { REQUIRED_STEPS, type SetupStep } from "./state";

export interface GuideStep {
  text: string;
  link?: { href: string; label: string };
  /** A command or a value to copy. */
  code?: string;
}

export interface StepGuide {
  /** The rail's short name. */
  short: string;
  title: string;
  why: string;
  /** Steps outside the app, numbered, when there are any. Several groups when there are several ways. */
  guides?: { title: string; steps: GuideStep[] }[];
  /** What closes in the app while this step isn't set up: optional steps only. */
  skip?: string[];
}

export const GUIDE: Record<SetupStep, StepGuide> = {
  welcome: {
    short: "Welcome",
    title: "Your job hunt, with you in charge",
    why: "The app finds jobs, scores them against your profile and prepares everything to apply. It never sends, submits or applies by itself: every email and every form waits for your press.",
  },
  ai: {
    short: "Your AI",
    title: "Pick the AI that reads and writes for you",
    why: "Scores, drafts, form answers and messages come from an AI you choose: Claude Code or Codex with your own account, an API key (Claude, OpenAI, OpenRouter, Gemini), or a model running on this computer. Press Test on a row once it's set: the step is done when an AI answers.",
    guides: [
      {
        title: "Claude Code (an API key, or your Claude plan)",
        steps: [
          { text: "Install it. On Windows, in PowerShell:", code: "irm https://claude.ai/install.ps1 | iex", link: { href: "https://code.claude.com/docs/en/setup", label: "Other ways to install" } },
          { text: "Open a new terminal, run claude once and sign in. An Anthropic Console account pays for what you use, and a Claude plan uses your plan's limit.", code: "claude" },
          {
            text: "Which one? Anthropic asks apps built on Claude to use an API key and describes plans as for ordinary, individual use. If you use a plan, read its rules first.",
            link: { href: "https://code.claude.com/docs/en/legal-and-compliance", label: "Anthropic's rules" },
          },
          { text: "Come back here and press Look again in Your AIs, then Test." },
        ],
      },
      {
        title: "An AI by API key, or on this computer",
        steps: [
          { text: "Claude: make a key on platform.claude.com and add credits there. It does everything here, web search included.", link: { href: "https://platform.claude.com/settings/keys", label: "Claude's keys" } },
          { text: "OpenAI, OpenRouter or Gemini: make an API key on their site. Ollama or LM Studio: start it with a model loaded." },
          { text: "In Your AIs, press Add an AI, pick it and paste the key." },
          { text: "In Who answers what, choose it and a model for each kind of request, then press Test." },
        ],
      },
    ],
  },
  profile: {
    short: "You",
    title: "Tell it who you are",
    why: "Your profile and CV are all the AI knows about you. It scores jobs and writes from them, and its checks flag any fact that isn't in them. Drop your resume to start: the AI drafts both, and you choose what to keep.",
  },
  search: {
    short: "What you want",
    title: "Say what jobs to look for",
    why: "A collect searches freehire with these words, and LinkedIn's public job search if you switch it on in Settings. Write the job titles and levels you want, in any field, or let the AI suggest them from your resume. The app turns them into searches each site understands.",
  },
  places: {
    short: "Where",
    title: "Choose where to look",
    why: "Countries, cities and remote: collects search these places, and jobs elsewhere are set aside. Countries at the top of a list are searched deeper.",
  },
  browser: {
    short: "Apply browser",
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
    skip: ["Filling application forms", "Finding email addresses with Mailmeteor"],
  },
  email: {
    short: "Email",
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
    skip: ["Sending emails from the app (you can still copy them)", "Gmail checks for confirmations and replies"],
  },
  pdf: {
    short: "PDF tools",
    title: "Install the PDF tools for drafts",
    why: "Drafts turn your tailored CV and cover letter into PDFs with LaTeX, then read them back to check them. That needs pdflatex, pdftotext and pdftoppm on this computer.",
    guides: [
      {
        title: "Windows",
        steps: [
          { text: "Install MiKTeX: it brings pdflatex and pdftoppm. Let it install missing packages on the fly.", link: { href: "https://miktex.org/download", label: "MiKTeX download" } },
          { text: "Git for Windows brings pdftotext (start.cmd needs Git too).", link: { href: "https://git-scm.com/download/win", label: "Git for Windows" } },
          { text: "Restart the app from a new terminal, then press Check again." },
        ],
      },
      {
        title: "macOS",
        steps: [{ text: "With Homebrew:", code: "brew install --cask mactex-no-gui && brew install poppler" }, { text: "Restart the app from a new terminal, then press Check again." }],
      },
      {
        title: "Linux",
        steps: [{ text: "With your package manager, for example:", code: "sudo apt install texlive-latex-extra poppler-utils" }, { text: "Press Check again." }],
      },
    ],
    skip: ["Drafts: the tailored CV and cover letter PDFs"],
  },
  auto: {
    short: "Automatic",
    title: "Decide what may run by itself",
    why: "Everything starts off: collects, Gmail checks, scores and drafts run only when you press their buttons. Switch on what you'd like the app to do on its own while it runs. You can change this any time in Settings.",
  },
};

export const isRequired = (step: SetupStep) => step === "welcome" || REQUIRED_STEPS.includes(step);

/** The features as the finish step lists them. */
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
