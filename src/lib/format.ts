/** How the screens write dates, money and counts. */

const DAY = 86_400_000;

/** How long ago, in words: "just now", "40 min ago", "3 h ago", "yesterday", "5 days ago", "3 weeks ago". */
export function ago(iso: string | null, now = new Date()): string {
  if (!iso) return "-";
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < DAY) return `${Math.floor(ms / 3_600_000)} h ago`;
  const days = Math.floor(ms / DAY);
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

/** A date: "2 Nov 2026". */
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** A time of day in your clock: "20:30". */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Dollars at API prices: "$0.42", "$0.005". */
export const usd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(3) : n.toFixed(2)}`;

/** A token count, short: 840, 9.8k, 1.2M. */
export const compact = (n: number) => (n < 1000 ? String(n) : n < 1_000_000 ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k` : `${(n / 1_000_000).toFixed(1)}M`);

/** How long something took: "41 s", "2 min 5 s", "1 h 3 min". */
export function took(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** Each kind of run, as the screens name it. */
export const RUN_NAMES: Record<string, string> = { collect: "Collecting jobs", check: "Free checks", fit: "Fit check", freshness: "Freshness check", draft: "Drafting", add: "Adding your job", fill: "Filling a form", mail: "Checking Gmail", fix: "Suggesting fixes", revise: "Applying fixes", contact: "Finding a contact", "email-find": "Opening Mailmeteor", "email-read": "Reading Mailmeteor", message: "Writing messages", companies: "Finding companies", register: "Reading a sponsor register", research: "Researching companies", opinions: "What people say", people: "Finding people at companies", "company-message": "Writing messages", resume: "Reading your resume", backup: "Backing up your data" };

/** A size on the disk: "43 MB". */
export const megabytes = (bytes: number) => (bytes < 1_000_000 ? "under 1 MB" : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
