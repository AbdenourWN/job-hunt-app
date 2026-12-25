/**
 * Which emails a Gmail check looks at, and which application each could be about. Free: plain code, before
 * any Claude request. Claude then reads only the emails that name a company you applied to.
 */
import type { Application } from "@/db/applications";
import { companyKey, normalize } from "@/lib/text";
import type { MailMessage } from "./google";

/** An email can't be about an application sent more than this long after it (you may press Sent a day late). */
const SLACK_MS = 2 * 86_400_000;
/** How far back a check looks at most. */
const MAX_DAYS = 120;

/** The names an application's emails would use: the letter's (as Claude cleaned it) and the job site's, when short. */
export function namesOf(app: Pick<Application, "job" | "draft">): string[] {
  const names = [app.draft?.letter.company ?? "", companyKey(app.job.company)].map((n) => n.replace(/["()]/g, " ").trim());
  return [...new Set(names.filter((n) => n.length >= 3 && n.split(/\s+/).length <= 3).map((n) => n.toLowerCase()))];
}

// Words such emails use: a company name alone would bring every newsletter that mentions it.
const ABOUT = ["application", "applying", "applied", "apply", "interview", "candidate", "candidacy", "position", "role", "unfortunately", "offer", "recruiter", "recruitment", "hiring", "next steps", "candidature", "bewerbung"];

/** The Gmail search: mail you got since your first application went out that names a company and reads like hiring mail. */
export function mailQuery(apps: Application[], now = new Date()): string | null {
  const names = [...new Set(apps.flatMap(namesOf))];
  if (!names.length) return null;
  const first = Math.min(...apps.map((a) => Date.parse(a.job.sentAt!)));
  const since = new Date(Math.max(first - SLACK_MS, now.getTime() - MAX_DAYS * 86_400_000));
  const day = `${since.getUTCFullYear()}/${since.getUTCMonth() + 1}/${since.getUTCDate()}`;
  const any = (words: string[]) => `(${words.map((w) => `"${w}"`).join(" OR ")})`;
  return `after:${day} -in:sent -in:chats -in:spam -in:trash ${any(names)} ${any(ABOUT)}`;
}

/** The applications an email names, among the ones sent before it came. */
export function candidatesFor(msg: MailMessage, apps: Application[]): Application[] {
  const text = ` ${normalize(`${msg.from} ${msg.subject} ${msg.text}`)} `;
  return apps.filter((a) => Date.parse(a.job.sentAt!) - SLACK_MS <= Date.parse(msg.receivedAt) && namesOf(a).some((n) => text.includes(` ${normalize(n)} `)));
}
