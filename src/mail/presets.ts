/** The mail providers Settings → Email knows, with their servers: no sending code, so screens can use it too. */
export const SENDER_PROVIDERS = ["gmail", "icloud", "fastmail", "yahoo", "other"] as const;
export type SenderProvider = (typeof SENDER_PROVIDERS)[number];

export interface Preset {
  name: string;
  host: string;
  port: number;
  /** Where you make the app password, when the provider has one page for it. */
  passwordUrl: string | null;
  /** How to get one, in a sentence. */
  help: string;
}

/** The providers' own settings, from their help pages (checked 2026-12-24). Outlook.com no longer takes app passwords. */
export const PRESETS: Record<Exclude<SenderProvider, "other">, Preset> = {
  gmail: { name: "Gmail", host: "smtp.gmail.com", port: 465, passwordUrl: "https://myaccount.google.com/apppasswords", help: "Turn on 2-Step Verification in your Google account, then make an app password." },
  icloud: { name: "iCloud Mail", host: "smtp.mail.me.com", port: 587, passwordUrl: "https://account.apple.com", help: "With two-factor authentication on, make an app-specific password under Sign-In and Security." },
  fastmail: { name: "Fastmail", host: "smtp.fastmail.com", port: 465, passwordUrl: null, help: "Make an app password in Fastmail's settings, under Privacy & Security." },
  yahoo: { name: "Yahoo Mail", host: "smtp.mail.yahoo.com", port: 465, passwordUrl: null, help: "Make an app password in your Yahoo account's security settings." },
};
