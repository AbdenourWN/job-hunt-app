/**
 * LinkedIn's public job pages, read without logging in. Its terms don't allow automated access, so the
 * app stays polite: one request at a time, about 3 seconds apart, and it stops at the first sign that
 * LinkedIn wants it to (LinkedInBlocked). Nothing tries to get around a block.
 */
import { loadHtml, readText } from "@/lib/html";
import { countriesIn } from "@/lib/places";
import { Pacer } from "@/lib/pacer";
import { htmlToText } from "@/lib/text";
import type { FoundJob } from "./types";

const SEARCH_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search";
const POSTING_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/";
// The app says what it is rather than pretending to be a browser; the rest is how these pages are normally asked for.
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; job-hunt-app; a personal job search)",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "X-Requested-With": "XMLHttpRequest",
};

/** Shared by every LinkedIn request in the worker, so two runs in a row stay spaced out too. */
export const linkedInPacer = new Pacer(3000);

/** How long to wait before each retry after a 429 ("too many requests") or a server error, when LinkedIn doesn't say. */
export const RETRY_WAITS = [5_000, 15_000, 30_000];

/** LinkedIn signalled that it wants the app to stop: a rate limit that lasts, a bot check or a login wall. */
export class LinkedInBlocked extends Error {
  constructor(why: string) {
    super(`LinkedIn asked the app to stop (${why})`);
    this.name = "LinkedInBlocked";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** LinkedIn's own "retry after" time, capped at 2 minutes. */
function retryAfterMs(res: Response): number | null {
  const seconds = Number(res.headers.get("retry-after"));
  return seconds > 0 ? Math.min(seconds, 120) * 1000 : null;
}

/**
 * The page's HTML, or null when it doesn't exist (404). A 429 or a server error is waited out and
 * retried, as a rate limit asks; when it lasts past the retries, LinkedIn stops for the run. A bot
 * check (999), a refusal (403) or a login wall stops it at once: those are never retried.
 */
async function getHtml(url: string, fetcher: typeof fetch, waits: number[]): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetcher(url, { headers: HEADERS, redirect: "follow", signal: AbortSignal.timeout(20_000) });
    if (res.status === 404 || res.status === 410) return null;
    if (res.status === 999 || res.status === 403) throw new LinkedInBlocked(`status ${res.status}`);
    if (/authwall|\/login|checkpoint/.test(res.url)) throw new LinkedInBlocked("a login wall");
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= waits.length) {
        if (res.status === 429) throw new LinkedInBlocked(`status 429, still after ${waits.length} retries`);
        throw new Error(`LinkedIn answered ${res.status} ${res.statusText}`);
      }
      await sleep(retryAfterMs(res) ?? waits[attempt]);
      continue;
    }
    if (!res.ok) throw new Error(`LinkedIn answered ${res.status} ${res.statusText}`);
    return readText(res);
  }
}

/** The company's page name in a linkedin.com/company/{name} link, or null. */
export function companyPage(href: string | undefined): string | null {
  const name = href?.match(/linkedin\.com\/company\/([^/?#]+)/)?.[1];
  return name ? decodeURIComponent(name) : null;
}

/** The job cards on a search results page. `searched` is the location searched: the fallback country. */
export function parseSearch(html: string, searched: string): FoundJob[] {
  const $ = loadHtml(html);
  const fallback = countriesIn(searched);
  const jobs: FoundJob[] = [];
  $("[data-entity-urn^='urn:li:jobPosting:']").each((_, el) => {
    const card = $(el);
    const id = card.attr("data-entity-urn")!.split(":").pop()!;
    const title = card.find(".base-search-card__title").text().trim();
    const company = card.find(".base-search-card__subtitle").text().trim();
    if (!id || !title || !company) return;
    const location = card.find(".job-search-card__location").text().trim() || null;
    const companyLinkedIn = companyPage(card.find(".base-search-card__subtitle a").attr("href"));
    const found = countriesIn(location);
    jobs.push({
      source: "linkedin",
      sourceId: id,
      url: `https://www.linkedin.com/jobs/view/${id}`,
      title,
      company,
      location,
      countries: found.length ? found : fallback,
      cities: [],
      workMode: searched === "Remote" || /\(remote\)/i.test(location ?? "") ? "remote" : /\(hybrid\)/i.test(location ?? "") ? "hybrid" : null,
      seniority: null,
      postedAt: card.find("time[datetime]").attr("datetime") ?? null,
      description: null,
      details: companyLinkedIn ? { companyLinkedIn } : {},
    });
  });
  return jobs;
}

/** Jobs on a LinkedIn results page. */
export const LINKEDIN_PAGE = 10;

/**
 * One page of a LinkedIn search: the newest jobs for the keywords in one location, posted in the last `days`,
 * 10 a page. `page` 0 is the newest.
 */
export async function searchLinkedIn(
  keywords: string,
  location: string,
  days: number,
  fetcher: typeof fetch = fetch,
  waits: number[] = RETRY_WAITS,
  page = 0,
): Promise<FoundJob[]> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("keywords", keywords);
  url.searchParams.set("location", location);
  url.searchParams.set("f_TPR", `r${days * 86_400}`);
  url.searchParams.set("sortBy", "DD");
  url.searchParams.set("start", String(page * LINKEDIN_PAGE));
  const html = await getHtml(url.toString(), fetcher, waits);
  return html ? parseSearch(html, location) : [];
}

export interface LinkedInPosting {
  /** The page's own title, company and place: a collect has them from the search, a pasted link only from here. */
  title: string | null;
  company: string | null;
  location: string | null;
  description: string | null;
  /** LinkedIn shows "No longer accepting applications". */
  closed: boolean;
  /** LinkedIn's own labels: "Entry level", "Internship", "Mid-Senior level"… */
  seniority: string | null;
  employmentType: string | null;
  /** The company's LinkedIn page name, from the link on its name. */
  companyLinkedIn: string | null;
}

export function parsePosting(html: string): LinkedInPosting {
  const $ = loadHtml(html);
  const markup = $(".show-more-less-html__markup").first().html() ?? $(".description__text").first().html();
  const criteria = new Map<string, string>();
  $(".description__job-criteria-item").each((_, el) => {
    criteria.set($(el).find(".description__job-criteria-subheader").text().trim().toLowerCase(), $(el).find(".description__job-criteria-text").text().trim());
  });
  const text = (selector: string) => $(selector).first().text().replace(/\s+/g, " ").trim() || null;
  return {
    title: text(".top-card-layout__title, .topcard__title"),
    company: text(".topcard__org-name-link, .topcard__flavor:not(.topcard__flavor--bullet)"),
    location: text(".topcard__flavor--bullet"),
    description: markup ? htmlToText(markup) || null : null,
    closed: $(".closed-job").length > 0 || /no longer accepting applications/i.test($(".top-card-layout").text()),
    seniority: criteria.get("seniority level") ?? null,
    employmentType: criteria.get("employment type") ?? null,
    companyLinkedIn: companyPage($(".topcard__org-name-link").first().attr("href")),
  };
}

/** A posting's page; null when LinkedIn says it no longer exists. */
export async function fetchLinkedInPosting(id: string, fetcher: typeof fetch = fetch, waits: number[] = RETRY_WAITS): Promise<LinkedInPosting | null> {
  const html = await getHtml(`${POSTING_URL}${encodeURIComponent(id)}`, fetcher, waits);
  return html ? parsePosting(html) : null;
}
