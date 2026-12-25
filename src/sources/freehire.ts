/**
 * freehire.me: a job aggregator with a public JSON API. Its search returns each posting's full text,
 * plus a summary and a list of requirements, so its jobs need no page fetch.
 */
import type { JobDetails, WorkMode } from "@/db/schema";
import type { Pacer } from "@/lib/pacer";
import { cleanUrl } from "@/lib/text";
import type { FoundJob, Searches } from "./types";

const SEARCH_URL = "https://freehire.me/api/v1/agent/jobs/search";
const UA = "job-hunt-app (a personal job search)";

/** One job as the API sends it; only the fields the app reads. */
interface RawJob {
  public_slug: string;
  /** The posting's own link. freehire's free API leaves it empty wherever it gives apply_url. */
  url: string;
  /** freehire's redirect to the employer's page: https://freehire.me/api/v1/go/{slug}?src=… */
  apply_url?: string | null;
  /** The job site freehire read it from. */
  source?: string;
  title: string;
  company: string;
  location: string | null;
  countries?: string[];
  cities?: string[];
  work_mode?: string | null;
  posted_at?: string | null;
  closed_at?: string | null;
  description?: string | null;
  enrichment?: {
    summary?: string;
    seniority?: string;
    category?: string;
    posting_language?: string;
    timezone_note?: string;
    employment_type?: string;
    requirements?: { text: string; priority: string }[];
    salary_min?: number;
    salary_max?: number;
    salary_currency?: string;
    salary_period?: string;
  };
}

const WORK_MODES: readonly string[] = ["remote", "hybrid", "onsite"];

function salaryOf(e: NonNullable<RawJob["enrichment"]>): string | undefined {
  if (!e.salary_min && !e.salary_max) return undefined;
  const range = [e.salary_min, e.salary_max].filter(Boolean).map((n) => n!.toLocaleString("en")).join("–");
  return [range, e.salary_currency, e.salary_period && `a ${e.salary_period}`].filter(Boolean).join(" ");
}

/**
 * Where the posting is: its own link when freehire gives it; else freehire's redirect, which forwards to the
 * employer's page when you open it (marked as coming from the API, as freehire asks); else freehire's own page for
 * it, where a vacancy that takes applications on freehire is. Never empty.
 */
export function postingLink(raw: Pick<RawJob, "url" | "apply_url" | "public_slug">): string {
  if (raw.url) return cleanUrl(raw.url);
  if (raw.apply_url) {
    try {
      const go = new URL(raw.apply_url);
      go.searchParams.set("src", "api");
      return go.toString();
    } catch {
      // Not a link: fall through to freehire's page.
    }
  }
  return `https://freehire.me/jobs/${encodeURIComponent(raw.public_slug)}`;
}

/** True for a link the app made from freehire's redirect or page, which a later look may replace with a better one. */
export const isFreehireLink = (url: string) => url === "" || url.startsWith("https://freehire.me/");

export function toFoundJob(raw: RawJob): FoundJob {
  const e = raw.enrichment ?? {};
  const details: JobDetails = {
    summary: e.summary,
    requirements: e.requirements?.map((r) => ({ text: r.text, priority: r.priority })),
    postingLanguage: e.posting_language,
    remoteNote: e.timezone_note,
    employmentType: e.employment_type,
    category: e.category,
    salary: salaryOf(e),
    site: raw.source || undefined,
  };
  return {
    source: "freehire",
    sourceId: raw.public_slug,
    url: postingLink(raw),
    title: raw.title.trim(),
    company: raw.company.trim(),
    location: raw.location || null,
    countries: (raw.countries ?? []).map((c) => c.toLowerCase()),
    cities: raw.cities ?? [],
    workMode: raw.work_mode && WORK_MODES.includes(raw.work_mode) ? (raw.work_mode as WorkMode) : null,
    seniority: e.seniority ?? null,
    postedAt: raw.posted_at ?? null,
    description: raw.description?.trim() || null,
    details: Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)) as JobDetails,
  };
}

/** What freehire knows today about whether a posting is still open. */
export interface FreehireStatus {
  /** When freehire saw it close; null while it is open. */
  closedAt: string | null;
  /** When a re-crawl last confirmed it was still live. */
  lastSeenAt: string | null;
  /** "fresh", "stale" or "likely-evergreen". */
  reality: string | null;
  reposts: number;
  /** The posting date looks refreshed rather than real. */
  fakeFreshness: boolean;
  /** Ghost-job signals that fired, such as "ats_absent" (not found on the employer's own job site). */
  ghost: string[];
  /** Where the posting is now (see postingLink). */
  link: string;
}

/** One posting's status, by its slug; null when freehire no longer knows it. A spent rate limit throws. */
export async function freehireStatus(slug: string, fetcher: typeof fetch = fetch): Promise<FreehireStatus | null> {
  const res = await fetcher(`https://freehire.me/api/v1/jobs/${encodeURIComponent(slug)}`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new Error(`freehire answered ${res.status} ${res.statusText}`);
  const body = (await res.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
  const job = (body.data ?? body) as {
    url?: string;
    apply_url?: string | null;
    closed_at?: string | null;
    last_seen_at?: string | null;
    reality?: { class?: string; repost_count?: number; fake_freshness?: boolean } | null;
    ghost?: { criteria?: string[] } | null;
  };
  return {
    closedAt: job.closed_at ?? null,
    lastSeenAt: job.last_seen_at ?? null,
    reality: job.reality?.class ?? null,
    reposts: job.reality?.repost_count ?? 0,
    fakeFreshness: job.reality?.fake_freshness ?? false,
    ghost: job.ghost?.criteria ?? [],
    link: postingLink({ url: job.url ?? "", apply_url: job.apply_url, public_slug: slug }),
  };
}

/** Jobs a page: freehire's most. */
export const PAGE_SIZE = 100;

export interface FreehireOptions {
  /** Pages to read at most; it stops sooner at the last one. */
  pages?: number;
  /** Sites to leave out, by freehire's source name: "whatjobs" also leaves out whatjobs-nl, whatjobs-es… */
  skip?: string[];
  /** Posting languages to leave out, by code: the ones you don't speak, which the free checks would drop. */
  notIn?: string[];
  /** Spaces the pages out. */
  pacer?: Pacer;
}

/**
 * Runs one freehire search: the fresh (not ghost or reposted) jobs posted in the last `days`, a page of 100 at a
 * time. It leaves out the sites you skip and postings in languages you don't speak, so every page holds
 * jobs that can pass.
 */
export async function searchFreehire(search: Searches["freehire"][number], days: number, fetcher: typeof fetch = fetch, opts: FreehireOptions = {}): Promise<FoundJob[]> {
  const jobs: FoundJob[] = [];
  for (let page = 0; page < (opts.pages ?? 1); page++) {
    const url = new URL(SEARCH_URL);
    url.searchParams.set("limit", String(PAGE_SIZE));
    url.searchParams.set("offset", String(page * PAGE_SIZE));
    url.searchParams.set("description_format", "text");
    url.searchParams.set("posted_within_days", String(days));
    url.searchParams.set("reality", "fresh");
    for (const site of opts.skip ?? []) url.searchParams.append("source_exclude", site);
    for (const lang of opts.notIn ?? []) url.searchParams.append("posting_language_exclude", lang);
    for (const [key, value] of Object.entries(search.params)) {
      for (const v of [value].flat()) url.searchParams.append(key, v);
    }
    await opts.pacer?.wait();
    const res = await fetcher(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`freehire answered ${res.status} ${res.statusText}`);
    const body = (await res.json()) as { data?: RawJob[]; meta?: { total?: number } };
    const data = body.data ?? [];
    jobs.push(...data.filter((j) => !j.closed_at).map(toFoundJob));
    if (data.length < PAGE_SIZE || (body.meta?.total ?? Infinity) <= (page + 1) * PAGE_SIZE) break;
  }
  return jobs;
}
