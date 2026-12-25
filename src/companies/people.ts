/**
 * Free places to find people at a company, before any Claude request: its own Team or Leadership page, and the
 * public members of its GitHub organisation through GitHub's public API. Members show publicly that they work on
 * the company's code: the app keeps their name, bio and profile link, never their email (GitHub's terms forbid
 * using it for unsolicited mail).
 */
import { loadHtml } from "@/lib/html";
import { fetchHtml, openable } from "@/contacts/check";
import type { FoundPerson } from "@/db/contacts";
import { MustWait } from "@/lib/must-wait";
import { Pacer } from "@/lib/pacer";
import { companyKey, htmlToText, normalize } from "@/lib/text";
import { PAGE_CHARS, siteName } from "./site";

const TEAM = /\b(team|our team|ons team|leadership|management|founders|who we are|wie (zijn )?wij|people|meet us)\b/i;
const TEAM_PATH = /\/(team|our-team|ons-team|leadership|management|founders|people|about\/team|over-ons\/team)\/?$/i;

/** A page with the team on it, linked from the home or About page: by its address first, then its words. */
export function teamLink(html: string, base: URL): URL | null {
  const $ = loadHtml(html);
  let byWords: URL | null = null;
  for (const a of $("a[href]").toArray()) {
    const href = $(a).attr("href") ?? "";
    let url: URL | null;
    try {
      url = openable(new URL(href, base).toString());
    } catch {
      url = null;
    }
    if (!url || siteName(url.hostname) !== siteName(base.hostname) || url.toString() === base.toString()) continue;
    if (TEAM_PATH.test(url.pathname)) return url;
    byWords ??= TEAM.test(`${$(a).text()} ${url.pathname.replace(/[-_/]/g, " ")}`) ? url : null;
  }
  return byWords;
}

const NOT_AN_ORG = /^(features|about|enterprise|login|join|sponsors|orgs|topics|marketplace|pricing|security|site|apps|collections|explore|settings|customer-stories|readme|team|solutions|resources|open-source|contact)$/i;

/** The GitHub organisation a page links to ("github.com/acme" or one of its repositories). */
export function githubOrgIn(html: string): string | null {
  for (const m of html.matchAll(/https?:\/\/(?:www\.)?github\.com\/([a-z0-9](?:[a-z0-9-]{0,38}))(?=[/"'?#\s<]|$)/gi)) {
    if (!NOT_AN_ORG.test(m[1])) return m[1];
  }
  return null;
}

/** The company's Team page, when its home or About page links one: its URL and text. */
export async function readTeamPage(website: string, fetcher: typeof fetch, pacer: Pacer): Promise<{ url: string; text: string; htmls: string[] } | null> {
  const start = openable(`https://${website}/`);
  if (!start) return null;
  const home = await fetchHtml(fetcher, start, pacer);
  if (!home.ok) return null;
  const link = teamLink(home.html, home.url);
  if (!link) return { url: home.url.toString(), text: "", htmls: [home.html] };
  const team = await fetchHtml(fetcher, link, pacer);
  if (!team.ok) return { url: home.url.toString(), text: "", htmls: [home.html] };
  return { url: team.url.toString(), text: htmlToText(team.html).slice(0, PAGE_CHARS), htmls: [home.html, team.html] };
}

const GITHUB = "https://api.github.com";
/** GitHub members kept per company, and looked at to find them. */
export const MOST_GITHUB_PEOPLE = 2;
const MEMBERS_LOOKED_AT = 5;

/** Asks GitHub's public API; when its hourly limit is spent, the run waits until GitHub says it resets. */
async function github<T>(path: string, fetcher: typeof fetch, pacer: Pacer): Promise<T | null> {
  await pacer.wait();
  const res = await fetcher(`${GITHUB}${path}`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "job-hunt-app (a personal job search)" }, signal: AbortSignal.timeout(15_000) });
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    throw new MustWait("GitHub's hourly limit for the app is spent", new Date(Number.isFinite(reset) && reset > 0 ? reset * 1000 + 5_000 : Date.now() + 3_600_000));
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return (await res.json()) as T;
}

interface GithubUser {
  login: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  html_url: string;
}

/**
 * The company's organisation on GitHub: the one its pages link, or else one GitHub's search finds whose website is
 * the company's own. Null when neither.
 */
export async function findGithubOrg(company: string, website: string | null, htmls: string[], fetcher: typeof fetch, pacer: Pacer): Promise<string | null> {
  for (const html of htmls) {
    const org = githubOrgIn(html);
    if (org) return org;
  }
  if (!website) return null;
  const found = await github<{ items: { login: string; type: string }[] }>(`/search/users?q=${encodeURIComponent(`${company} type:org`)}&per_page=3`, fetcher, pacer);
  for (const item of found?.items ?? []) {
    const org = await github<{ blog: string | null }>(`/orgs/${encodeURIComponent(item.login)}`, fetcher, pacer);
    const blog = org?.blog ? openable(/^https?:/i.test(org.blog) ? org.blog : `https://${org.blog}`) : null;
    if (blog && siteName(blog.hostname) === siteName(website)) return item.login;
  }
  return null;
}

/**
 * Up to two public members of the organisation with a full name, who don't say on GitHub they work elsewhere:
 * developers, as a team member to write to.
 */
export async function githubPeople(company: string, org: string, fetcher: typeof fetch, pacer: Pacer): Promise<FoundPerson[]> {
  const members = (await github<{ login: string }[]>(`/orgs/${encodeURIComponent(org)}/public_members?per_page=30`, fetcher, pacer)) ?? [];
  const key = companyKey(company);
  const people: FoundPerson[] = [];
  for (const m of members.slice(0, MEMBERS_LOOKED_AT)) {
    if (people.length >= MOST_GITHUB_PEOPLE) break;
    const user = await github<GithubUser>(`/users/${encodeURIComponent(m.login)}`, fetcher, pacer);
    const name = user?.name?.trim().replace(/\s+/g, " ") ?? "";
    if (!user || normalize(name).split(" ").length < 2) continue;
    // "@globex" in their profile: they may have moved on, and this isn't their company any more.
    const elsewhere = user.company && !normalize(user.company).includes(key.split(" ")[0]) && !normalize(user.company).includes(normalize(org));
    if (elsewhere) continue;
    people.push({
      name,
      role: `Developer, public member of ${org} on GitHub`,
      kind: "team member",
      sourceUrl: user.html_url,
      check: "github",
      linkedinUrl: null,
      mayHaveLeft: false,
      why: `Shows publicly on GitHub that they work on ${company}'s code`,
      about: user.bio?.trim().slice(0, 200) || null,
      githubUrl: user.html_url,
    });
  }
  return people;
}

/**
 * The company's GitHub members, as the people searches use them: none, with a note, when GitHub can't help this
 * time (it answered with an error, or its hourly limit is spent). GitHub is a free extra, so neither fails a search;
 * with `waitForLimit` a spent limit makes the run wait for it instead (a company search, which runs in the background).
 */
export async function githubMembers(
  company: string,
  website: string | null,
  htmls: string[],
  fetcher: typeof fetch,
  pacer: Pacer,
  opts: { waitForLimit: boolean },
): Promise<{ people: FoundPerson[]; note: string | null }> {
  try {
    const org = await findGithubOrg(company, website, htmls, fetcher, pacer);
    return { people: org ? await githubPeople(company, org, fetcher, pacer) : [], note: null };
  } catch (err) {
    if (err instanceof MustWait && opts.waitForLimit) throw err;
    return { people: [], note: err instanceof MustWait ? "GitHub's hourly limit was spent: no GitHub members this time." : `GitHub couldn't be read (${(err as Error).message}).` };
  }
}
