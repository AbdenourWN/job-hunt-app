/**
 * Checks what a contact search reported before you see any of it. Claude sees search results, not pages, so a
 * name it reports is a lead until the app finds it where Claude says it saw it: in the posting, or on the page it
 * cited, which the app opens once (a plain request that says what it is, a second apart). LinkedIn pages are never
 * opened: a person Claude saw only on a LinkedIn profile is kept, marked unchecked. Everything else that doesn't
 * hold up is thrown out, with why, and shown as such.
 */
import type { Job } from "@/db/jobs";
import type { ContactCheck, ContactKind, ThrownContact } from "@/db/schema";
import { Pacer } from "@/lib/pacer";
import { readText } from "@/lib/html";
import { companyKey, htmlToText, isLinkedIn, normalize } from "@/lib/text";
import type { ContactAnswer } from "./prompt";

export interface CheckedPerson {
  name: string;
  role: string;
  kind: ContactKind;
  sourceUrl: string;
  check: ContactCheck;
  linkedinUrl: string | null;
  mayHaveLeft: boolean;
  why: string | null;
}

export interface CheckedSearch {
  website: string | null;
  websiteChecked: boolean;
  emails: { address: string; sourceUrl: string }[];
  people: CheckedPerson[];
  thrown: ThrownContact[];
}

// The app says what it is, as it does on LinkedIn's job pages.
const USER_AGENT = "Mozilla/5.0 (compatible; job-hunt-app; a personal job search)";
const MOST_REDIRECTS = 4;

/** Hosts that are never a company's own site: job boards, applicant tracking systems, company data sites. */
export const NOT_A_COMPANY_SITE =
  /(^|\.)(linkedin|indeed|glassdoor|greenhouse|lever|ashbyhq|workable|smartrecruiters|teamtailor|recruitee|personio|join|myworkdayjobs|bamboohr|crunchbase|theorg|wellfound|arbeitnow|himalayas|justjoin|stepstone|welcometothejungle|builtin)\.[a-z.]+$/;

/** A link the app may open: http or https, a public name with a dot, no login in it, not LinkedIn. Null otherwise. */
export function openable(link: string): URL | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || !host.includes(".") || host.includes(":") || host.startsWith("[")) return null;
  if (/^[\d.]+$/.test(host) || /(^|\.)(localhost|local|internal|lan|home|test)$/.test(host)) return null;
  return isLinkedIn(url.toString()) ? null : url;
}

/** A LinkedIn profile link as https://www.linkedin.com/in/{name}/, or null when the link isn't one. */
export function profileUrl(link: string | null): string | null {
  if (!link || !isLinkedIn(link)) return null;
  const name = new URL(link).pathname.match(/^\/in\/([^/?#]+)/)?.[1];
  return name ? `https://www.linkedin.com/in/${name}/` : null;
}

/** The company's own site as a bare name ("acme.com"), or null when it isn't one. */
export function siteOf(raw: string | null): string | null {
  if (!raw) return null;
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || NOT_A_COMPANY_SITE.test(host)) return null;
  return openable(`https://${host}/`) ? host : null;
}

/** Text with names in it, ready to search: words lowercased, accents and punctuation gone, a space at each end. */
const searchable = (text: string) => ` ${normalize(text)} `;

/** Whether this full name is in searchable text: "Ana García" matches "ana garcia" and "García, Ana". One word isn't a full name. */
export function named(text: string, name: string): boolean {
  const words = normalize(name).split(" ").filter(Boolean);
  if (words.length < 2) return false;
  const reversed = [words.at(-1), ...words.slice(0, -1)].join(" ");
  return text.includes(` ${words.join(" ")} `) || text.includes(` ${reversed} `);
}

/** A page as the checks read it: searchable text, and its markup lowercased (for addresses); or why it couldn't be read. */
export type Page = { ok: true; text: string; raw: string } | { ok: false; why: string };
export type PageReader = (url: URL) => Promise<Page>;

/** A page's HTML and where it ended up after redirects, or why it couldn't be read. */
export type Html = { ok: true; html: string; url: URL } | { ok: false; why: string };

/**
 * Loads one page as the app does everywhere: a plain request that says what it is, paced by `pacer`. Redirects are
 * followed by hand, so one can't send the app to LinkedIn or to a local address.
 */
export async function fetchHtml(fetcher: typeof fetch, start: URL, pacer: Pacer): Promise<Html> {
  let url = start;
  try {
    for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
      await pacer.wait();
      const res = await fetcher(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/html,*/*;q=0.8" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (next) {
        const to = openable(new URL(next, url).toString());
        if (!to) return { ok: false, why: "the page sent the app somewhere it doesn't go" };
        url = to;
        continue;
      }
      if (res.status === 404 || res.status === 410) return { ok: false, why: "the page no longer exists" };
      if (!res.ok) return { ok: false, why: `the page answered ${res.status}` };
      return { ok: true, html: await readText(res), url };
    }
    return { ok: false, why: "the page kept redirecting" };
  } catch {
    return { ok: false, why: "the page didn't load" };
  }
}

/** Reads pages for one search: each address once, one at a time, about a second apart. */
export function pageReader(fetcher: typeof fetch, gapMs = 1000): PageReader {
  const pacer = new Pacer(gapMs, 0);
  const seen = new Map<string, Promise<Page>>();
  const read = async (start: URL): Promise<Page> => {
    const page = await fetchHtml(fetcher, start, pacer);
    return page.ok ? { ok: true, text: `${searchable(htmlToText(page.html))}${searchable(page.html)}`, raw: page.html.toLowerCase() } : page;
  };
  return (url) => {
    const key = url.toString();
    if (!seen.has(key)) seen.set(key, read(url));
    return seen.get(key)!;
  };
}

const ADDRESS = /^[^\s@<>()]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Keeps what holds up in a contact search's answer and says why the rest was thrown out. */
export async function checkAnswer(answer: ContactAnswer, job: Pick<Job, "company" | "url" | "description" | "details">, read: PageReader): Promise<CheckedSearch> {
  const posting = searchable(job.description ?? "");
  const postingRaw = (job.description ?? "").toLowerCase();
  const thrown: ThrownContact[] = [];
  const people: CheckedPerson[] = [];

  for (const p of answer.people) {
    const name = p.name.trim().replace(/\s+/g, " ");
    if (normalize(name).split(" ").length < 2) {
      thrown.push({ what: name || "A person with no name", why: "only one name: not enough to write to them" });
      continue;
    }
    if (people.some((q) => normalize(q.name) === normalize(name))) continue;
    const base = { name, role: p.role.trim(), kind: p.kind, sourceUrl: p.sourceUrl, linkedinUrl: profileUrl(p.linkedinUrl), mayHaveLeft: p.current === "unclear", why: p.why.trim() || null };
    if (named(posting, name)) {
      people.push({ ...base, check: "posting" });
      continue;
    }
    if (isLinkedIn(p.sourceUrl)) {
      const profile = profileUrl(p.sourceUrl);
      if (profile) people.push({ ...base, linkedinUrl: base.linkedinUrl ?? profile, check: "linkedin" });
      else thrown.push({ what: name, why: "Claude saw them on a LinkedIn page the app doesn't open, and the posting doesn't name them" });
      continue;
    }
    const url = openable(p.sourceUrl);
    if (!url) {
      thrown.push({ what: name, why: "the link Claude gave isn't one the app opens" });
      continue;
    }
    const page = await read(url);
    if (!page.ok) thrown.push({ what: name, why: `${page.why}, so nothing confirms them` });
    else if (named(page.text, name)) people.push({ ...base, check: "page" });
    else thrown.push({ what: name, why: "their name isn't on the page Claude cited" });
  }

  const emails: CheckedSearch["emails"] = [];
  for (const e of answer.publishedEmails) {
    const address = e.address.trim().toLowerCase().replace(/^mailto:/, "");
    if (!ADDRESS.test(address)) {
      thrown.push({ what: e.address, why: "not an email address" });
      continue;
    }
    if (emails.some((x) => x.address === address)) continue;
    if (postingRaw.includes(address)) {
      emails.push({ address, sourceUrl: job.url });
      continue;
    }
    const url = openable(e.sourceUrl);
    const page = url ? await read(url) : null;
    if (page?.ok && page.raw.includes(address)) emails.push({ address, sourceUrl: e.sourceUrl });
    else thrown.push({ what: address, why: page && !page.ok ? page.why : "it isn't on the page Claude cited" });
  }

  const website = siteOf(answer.website);
  if (answer.website && !website) thrown.push({ what: answer.website, why: "not the company's own site" });
  let websiteChecked = false;
  if (website) {
    const home = await read(new URL(`https://${website}/`));
    const key = companyKey(job.company);
    const word = key.split(" ").find((w) => w.length >= 3) ?? key;
    const slug = job.details.companyLinkedIn;
    websiteChecked = home.ok && ((!!word && home.text.includes(` ${word} `)) || (!!slug && home.text.includes(searchable(`linkedin.com/company/${slug}`))));
  }

  return { website, websiteChecked, emails, people, thrown };
}
