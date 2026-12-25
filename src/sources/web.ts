/**
 * A job you pasted the link of. LinkedIn links are read from LinkedIn's public job page (src/sources/linkedin.ts);
 * Greenhouse and SmartRecruiters from their public job APIs; any other site from the job data most job pages
 * carry for search engines (a schema.org JobPosting: Lever, Ashby, Workday, Teamtailor, Recruitee and many
 * company sites). A page without it, or one that turns the app away, is never worked around: you paste the text.
 */
import type { CheerioAPI } from "cheerio";
import { loadHtml, readText } from "@/lib/html";
import { z } from "zod";
import type { JobDetails, WorkMode } from "@/db/schema";
import { countriesIn } from "@/lib/places";
import { cleanUrl, htmlToText } from "@/lib/text";
import type { FoundJob } from "./types";

/** What the Add a job page sends: a link, and the posting's text when the link couldn't be read. */
export const AddParams = z.object({
  url: z.url({ protocol: /^https?$/ }),
  title: z.string().trim().min(1).max(300).optional(),
  company: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().max(200).optional(),
  text: z.string().trim().min(80).max(60_000).optional(),
  /** Set by the run once the job is saved. */
  jobId: z.number().int().optional(),
});
export type AddParams = z.infer<typeof AddParams>;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; job-hunt-app; a personal job search)",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/** The page couldn't be read; the message says why and what to do, for the Add a job page. */
export class ReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReadError";
  }
}

/** A LinkedIn job's id in any of its link shapes: /jobs/view/123, /jobs/view/some-title-123, ?currentJobId=123. */
export function linkedInJobId(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/.test(u.hostname)) return null;
  return u.searchParams.get("currentJobId")?.match(/^\d+$/)?.[0] ?? u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1] ?? null;
}

type Json = Record<string, unknown>;
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const nameOf = (v: unknown): string | null => str(v) ?? (v && typeof v === "object" ? str((v as Json).name) : null);

/** Every JobPosting in the page's JSON-LD blocks, wherever it sits (alone, in a list, in an @graph). */
function jobPostings($: CheerioAPI): Json[] {
  const found: Json[] = [];
  const visit = (node: unknown) => {
    for (const item of asArray(node)) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Json;
      if (asArray(obj["@type"]).includes("JobPosting")) found.push(obj);
      if (obj["@graph"]) visit(obj["@graph"]);
    }
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).text()));
    } catch {
      // A broken block: skip it.
    }
  });
  return found;
}

/** "Lisbon, Portugal" from schema.org places; the two-letter countries they name. */
function placesOf(jp: Json): { location: string | null; codes: string[] } {
  const names: string[] = [];
  const codes: string[] = [];
  for (const place of asArray(jp.jobLocation)) {
    const address = place && typeof place === "object" ? (place as Json).address : null;
    if (!address || typeof address !== "object") continue;
    const a = address as Json;
    const country = nameOf(a.addressCountry);
    if (country && /^[a-z]{2}$/i.test(country)) codes.push(country.toLowerCase());
    const parts = [str(a.addressLocality), str(a.addressRegion), country && !/^[a-z]{2}$/i.test(country) ? country : null].filter((p): p is string => !!p);
    // "London, London, United Kingdom": a region named like its city is said once.
    const name = parts.filter((p, i) => p !== parts[i - 1]).join(", ");
    if (name && !names.includes(name)) names.push(name);
  }
  return { location: names.join("; ") || null, codes };
}

function salaryOf(jp: Json): string | undefined {
  const s = jp.baseSalary as Json | undefined;
  const v = s?.value as Json | undefined;
  if (!v) return undefined;
  const range = [v.minValue, v.maxValue, v.value].filter((n) => typeof n === "number").map((n) => (n as number).toLocaleString("en"));
  if (!range.length) return undefined;
  return [range.slice(0, 2).join("–"), str(s?.currency), str(v.unitText) && `a ${str(v.unitText)!.toLowerCase()}`].filter(Boolean).join(" ");
}

/** The job a page's JobPosting describes, or null when the page has none with a title and a company. */
export function parseJobPage(html: string, url: string): FoundJob | null {
  const $ = loadHtml(html);
  const jp = jobPostings($).find((p) => str(p.title) && nameOf(p.hiringOrganization));
  if (!jp) return null;
  const { location, codes } = placesOf(jp);
  const remote = asArray(jp.jobLocationType).some((t) => /telecommute/i.test(String(t)));
  const description = htmlText(str(jp.description) ?? "") || null;
  const details: JobDetails = {
    employmentType: asArray(jp.employmentType).map(String).join(", ").replace(/_/g, " ").toLowerCase() || undefined,
    salary: salaryOf(jp),
    remoteNote: asArray(jp.applicantLocationRequirements).map(nameOf).filter(Boolean).join(", ") || undefined,
  };
  return {
    source: "web",
    sourceId: cleanUrl(url),
    url: cleanUrl(url),
    title: str(jp.title)!,
    company: nameOf(jp.hiringOrganization)!,
    location: remote && !location ? "Remote" : location,
    countries: [...new Set([...codes, ...countriesIn(location)])],
    cities: [],
    workMode: (remote ? "remote" : null) as WorkMode | null,
    seniority: null,
    postedAt: isoOrNull(jp.datePosted),
    description,
    details: Object.fromEntries(Object.entries(details).filter(([, v]) => v)) as JobDetails,
  };
}

/** Text from HTML that may be escaped once more ("&lt;p&gt;"), as job APIs send it. */
const htmlText = (raw: string) => htmlToText(/&lt;\w/.test(raw) ? loadHtml(raw).root().text() : raw);
const isoOrNull = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const modeIn = (text: string | null): WorkMode | null => (/\bremote\b/i.test(text ?? "") ? "remote" : /\bhybrid\b/i.test(text ?? "") ? "hybrid" : null);

/**
 * Sites whose job pages don't carry the job data, but whose public job APIs (made for job boards to
 * read) do: Greenhouse and SmartRecruiters. Null for any other link.
 */
export function jobApi(url: string): { api: string; read: (data: Json) => FoundJob | null } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const base = (over: Partial<FoundJob>): FoundJob => ({
    source: "web",
    sourceId: cleanUrl(url),
    url: cleanUrl(url),
    title: "",
    company: "",
    location: null,
    countries: [],
    cities: [],
    workMode: null,
    seniority: null,
    postedAt: null,
    description: null,
    details: {},
    ...over,
  });

  const gh = /^(?:job-boards|boards)(\.eu)?\.greenhouse\.io$/.exec(u.hostname) && u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
  if (gh) {
    const eu = u.hostname.includes(".eu.") ? ".eu" : "";
    return {
      api: `https://boards-api${eu}.greenhouse.io/v1/boards/${gh[1]}/jobs/${gh[2]}`,
      read: (d) => {
        const location = nameOf(d.location);
        const title = str(d.title);
        if (!title) return null;
        return base({ title, company: str(d.company_name) ?? gh[1], location, countries: countriesIn(location), workMode: modeIn(location), postedAt: isoOrNull(d.first_published ?? d.updated_at), description: htmlText(str(d.content) ?? "") || null });
      },
    };
  }

  const sr = u.hostname === "jobs.smartrecruiters.com" && u.pathname.match(/^\/([^/]+)\/(\d+)/);
  if (sr) {
    return {
      api: `https://api.smartrecruiters.com/v1/companies/${sr[1]}/postings/${sr[2]}`,
      read: (d) => {
        const title = str(d.name);
        const company = nameOf(d.company);
        if (!title || !company) return null;
        const loc = (d.location ?? {}) as Json;
        const location = str(loc.fullLocation)?.replace(/(,\s*)+/g, ", ").replace(/^, |, $/g, "") ?? null;
        const sections = Object.values(((d.jobAd as Json)?.sections ?? {}) as Record<string, Json>)
          .map((s) => [str(s.title), htmlText(str(s.text) ?? "")].filter(Boolean).join("\n"))
          .filter(Boolean);
        const country = str(loc.country)?.toLowerCase();
        return base({
          title,
          company,
          location,
          countries: [...new Set([...(country ? [country] : []), ...countriesIn(location)])],
          workMode: loc.remote ? "remote" : loc.hybrid ? "hybrid" : null,
          seniority: nameOf((d.experienceLevel as Json)?.label ?? null),
          postedAt: isoOrNull(d.releasedDate),
          description: sections.join("\n\n") || null,
          details: str((d.typeOfEmployment as Json)?.label) ? { employmentType: str((d.typeOfEmployment as Json).label)! } : {},
        });
      },
    };
  }
  return null;
}

/** One request, with the refusals that stop it: never retried or worked around. */
async function getPage(url: string, fetcher: typeof fetch, accept = HEADERS.Accept): Promise<Response> {
  let res: Response;
  try {
    res = await fetcher(url, { headers: { ...HEADERS, Accept: accept }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new ReadError(`The page didn't answer (${(err as Error).message}). Check the link, or paste the posting text.`);
  }
  if (res.status === 404 || res.status === 410) throw new ReadError("The site says this job doesn't exist: it may be closed.");
  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503) {
    throw new ReadError(`The site turned the app away (status ${res.status}). The app doesn't get around that: paste the posting text instead.`);
  }
  if (!res.ok) throw new ReadError(`The site answered ${res.status}. Paste the posting text instead.`);
  return res;
}

/** Reads a job from any site but LinkedIn: its public job API (Greenhouse, SmartRecruiters) or the job data in its page. One request. */
export async function readJobPage(url: string, fetcher: typeof fetch = fetch): Promise<FoundJob> {
  const api = jobApi(url);
  if (api) {
    const res = await getPage(api.api, fetcher, "application/json");
    let job: FoundJob | null = null;
    try {
      job = api.read((await res.json()) as Json);
    } catch {
      // Not the JSON expected: said below.
    }
    if (!job) throw new ReadError("The site's job API answered without the job. Paste the posting text instead.");
    return job;
  }
  const res = await getPage(url, fetcher);
  const html = await readText(res);
  if (/captcha|cf-chl|just a moment\.\.\.|are you a robot/i.test(html.slice(0, 20_000)) && !/application\/ld\+json/.test(html)) {
    throw new ReadError("The site showed a bot check. The app doesn't get around that: paste the posting text instead.");
  }
  const job = parseJobPage(html, res.url || url);
  if (!job) throw new ReadError("This page has no job data the app can read (some sites build it with scripts). Paste the posting text instead.");
  return job;
}

/** A job from text you pasted, with the title, company and place you typed. */
export function pastedJob(input: { url: string; title: string; company: string; location?: string | null; text: string }): FoundJob {
  const location = input.location?.trim() || null;
  const linkedIn = linkedInJobId(input.url);
  return {
    source: linkedIn ? "linkedin" : "web",
    sourceId: linkedIn ?? cleanUrl(input.url),
    url: linkedIn ? `https://www.linkedin.com/jobs/view/${linkedIn}` : cleanUrl(input.url),
    title: input.title.trim(),
    company: input.company.trim(),
    location,
    countries: countriesIn(location),
    cities: [],
    workMode: modeIn(location),
    seniority: null,
    postedAt: null,
    description: input.text.trim(),
    details: {},
  };
}
