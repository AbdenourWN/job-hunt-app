/**
 * The contact search's request: Claude searches the web for up to four people you could write to about an
 * application you sent (a recruiter, the hiring manager or a leader, people on the team), and for the company's
 * own site, as the company people search does (src/companies/people-prompt.ts). It also gets the company's team page
 * when the app could read it; public members of its GitHub join them (src/worker/contact.ts). It sees search
 * results, not whole pages, so what it reports is a lead: src/contacts/check.ts keeps a name only when the app finds it where Claude says it saw it.
 * It may look for public LinkedIn profiles as search engines index them: the search runs on Anthropic's side,
 * so nothing reaches LinkedIn from your connection, and the app never opens a profile (it's kept as unchecked).
 */
import { z } from "zod";
import { fieldName, isTech, leaders, peers, type Candidate } from "@/candidate/words";
import type { Job } from "@/db/jobs";
import { CONTACT_KINDS } from "@/db/schema";

/** The most people one search reports. */
export const MOST_PEOPLE = 4;
/** The posting text Claude reads, at most: the top names the team, and sometimes who writes it. */
const POSTING_CHARS = 6000;

export const contactSystem = (c: Candidate) => `You find people a job applicant in ${fieldName(c)} could write to after applying, and the company's own website. You can only search the web: you see search results, not whole pages.

Who to look for, best first, at most ${MOST_PEOPLE} people, one or two of each:
1. kind "recruiter": the recruiter or talent acquisition person for this role, office or team.
2. kind "hiring manager": the hiring manager or the lead of the team the posting names. At a company of under about 200 people, ${isTech(c) ? "a CTO, head of engineering or technical founder" : `${leaders(c)}, or the owner or founder,`} counts.
3. kind "team member": ${peers(c)} on that team: someone the team page names, ${isTech(c) ? "an engineering blog author" : "an author on the company's site"}, a conference speaker.
People the posting itself names come first. Prefer people at the office the posting names. Leave out anyone who neither hires for this work nor does it.

Where to look: the posting, the team page text given, the company's own pages (careers, team, about, blog, legal notice), conference talks, then public LinkedIn profiles as search engines show them. Large companies rarely name recruiters anywhere else, so when the company's pages name no one, search for profiles, for example: site:linkedin.com/in "Acme" recruiter Berlin, or site:linkedin.com/in "Acme" "talent acquisition". A profile result counts only when its title or snippet shows the person's current role at this company.

Rules:
- Report only a person you saw named, with their full name, in a search result, the posting or the team page text, and give that result's URL (or the posting's or the team page's URL). Never guess a name, never join parts of two results, never build one from an email pattern.
- The source must show they work at this company now. If it might be old, set current to "unclear".
- If a search result is that person's LinkedIn profile, give its URL as linkedinUrl (and as sourceUrl when the profile is where you saw them). Search for people's profiles only: never for LinkedIn company, job or search pages.
- about: what the source says about them in under 30 words (their focus, a talk, a post, how long they've been there); empty when it says nothing more than their role. Never more than the source says.
- Website: the company's own domain, like acme.com: not a job board, an applicant tracking system or LinkedIn.
- Published emails: only an address the posting or the company publishes for applicants, recruiting or this team, with the URL where it appears. Never build an address from a name.
- A blank is better than a wrong person: if you find no one you are sure about, return no people and say why in notes.
- Use at most 6 searches. Keep notes to 2 or 3 sentences.`;

export const ContactAnswer = z.object({
  website: z.string().nullable().describe("The company's own domain, like acme.com, or null"),
  people: z
    .array(
      z.object({
        name: z.string().describe("Their full name, as the source writes it"),
        role: z.string().describe("Their job at the company"),
        kind: z.enum(CONTACT_KINDS),
        sourceUrl: z.string().describe("The search result or posting where you saw them named"),
        linkedinUrl: z.string().nullable().describe("Their LinkedIn profile, only when a search result was it"),
        current: z.enum(["yes", "unclear"]),
        about: z.string().optional().describe("What the source says about them, under 30 words, or empty"),
        why: z.string().describe("One sentence: why they are the person to write to"),
      }),
    )
    .max(MOST_PEOPLE),
  publishedEmails: z.array(z.object({ address: z.string(), sourceUrl: z.string() })).max(3),
  notes: z.string(),
});
export type ContactAnswer = z.output<typeof ContactAnswer>;

/** The question: the job, the company's site and team page when the app knows them, its LinkedIn page, and the posting. */
export function contactPrompt(job: Pick<Job, "company" | "title" | "location" | "url" | "description" | "details">, today: Date, site: { website: string; team: { url: string; text: string } | null } | null = null): string {
  const slug = job.details.companyLinkedIn;
  return [
    `Today is ${today.toISOString().slice(0, 10)}.`,
    `Company: ${job.company}`,
    ...(site ? [`Its website: ${site.website}`] : []),
    ...(slug ? [`Its LinkedIn page: linkedin.com/company/${slug}`] : []),
    ...(site?.team?.text ? ["", `Its team page (${site.team.url}):`, site.team.text, ""] : []),
    `Job: ${job.title}`,
    `Location: ${job.location ?? "not given"}`,
    `Posting: ${job.url}`,
    "",
    "The posting:",
    (job.description ?? "(no text)").slice(0, POSTING_CHARS),
  ].join("\n");
}
