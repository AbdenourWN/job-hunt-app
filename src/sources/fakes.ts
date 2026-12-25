/** Made-up answers shaped like freehire's and LinkedIn's, for the tests. */
import { EUROPE } from "@/lib/places";
import type { ListPlace, LocationList } from "./locations";
import type { Searches } from "./types";

export const freehireJob = (over: Record<string, unknown> = {}) => ({
  public_slug: "junior-backend-acme-x1",
  url: "https://boards.example.com/acme/123?utm_source=freehire.me",
  title: "Junior Backend Engineer",
  company: "Acme",
  location: "Lisbon, Portugal",
  countries: ["pt"],
  cities: ["Lisbon"],
  work_mode: "hybrid",
  posted_at: "2026-10-30T10:00:00Z",
  closed_at: null,
  description: "We build APIs with Python.\nYou know FastAPI.",
  enrichment: {
    summary: "Junior backend role building APIs.",
    seniority: "junior",
    category: "backend",
    posting_language: "en",
    requirements: [{ text: "Python", priority: "required" }],
    salary_min: 30000,
    salary_max: 40000,
    salary_currency: "EUR",
    salary_period: "year",
  },
  ...over,
});

export const linkedInCard = (id: string, title: string, company: string, location: string) => `
  <li><div class="base-card base-search-card job-search-card" data-entity-urn="urn:li:jobPosting:${id}">
    <a class="base-card__full-link" href="https://nl.linkedin.com/jobs/view/x-${id}?position=1&amp;refId=abc"><span class="sr-only">${title}</span></a>
    <div class="base-search-card__info">
      <h3 class="base-search-card__title">
        ${title}
      </h3>
      <h4 class="base-search-card__subtitle"><a class="hidden-nested-link" href="https://www.linkedin.com/company/x">${company}</a></h4>
      <div class="base-search-card__metadata">
        <span class="job-search-card__location">${location}</span>
        <time class="job-search-card__listdate" datetime="2026-10-28">4 days ago</time>
      </div>
    </div>
  </div></li>`;

export const linkedInPosting = (description: string, { closed = false, seniority = "Entry level" } = {}) => `
  <section class="top-card-layout">
    <h2 class="top-card-layout__title">Software Engineer</h2>
    <h4 class="top-card-layout__second-subline"><span class="topcard__flavor"><a class="topcard__org-name-link" href="https://nl.linkedin.com/company/acme-corp?trk=public_jobs_topcard-org-name"> Acme </a></span><span class="topcard__flavor topcard__flavor--bullet"> Berlin, Germany </span></h4>
    ${closed ? '<figure class="closed-job"><figcaption>No longer accepting applications</figcaption></figure>' : ""}
  </section>
  <div class="show-more-less-html__markup">${description}</div>
  <ul class="description__job-criteria-list">
    <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Seniority level</h3><span class="description__job-criteria-text">${seniority}</span></li>
    <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Employment type</h3><span class="description__job-criteria-text">Full-time</span></li>
  </ul>`;

/** A fake fetch: answers by the first route whose text the URL contains, and keeps every URL asked. */
export function fakeFetch(routes: [string, () => Response][]) {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const route = routes.find(([part]) => url.includes(part));
    if (!route) return new Response("not found", { status: 404 });
    const res = route[1]();
    Object.defineProperty(res, "url", { value: url });
    return res;
  }) as typeof fetch;
  return { fetcher, asked };
}

export const json = (body: unknown) => () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
export const html = (body: string, status = 200) => () => {
  // Response refuses statuses outside 200–599, and LinkedIn's bot check answers 999.
  const res = new Response(body, { status: status > 599 ? 200 : status, headers: { "content-type": "text/html" } });
  if (status > 599) Object.defineProperties(res, { status: { value: status }, ok: { value: false } });
  return res;
};

const REMOTE = { work_mode: "remote", regions: ["eu", "uk", "mena", "africa", "global", "none"] };
const JUNIOR_TITLES = "title:junior OR title:graduate OR title:entry OR title:trainee";
const GRADUATE_TITLES =
  'title:"graduate software" OR title:"junior software" OR title:"graduate programme" OR title:"graduate program" OR title:"trainee software"';

/** Searches as an install from before "What you want" has them: junior developer jobs. */
export const devSearches: Searches = {
  days: 14,
  freehire: [
    { name: "backend, junior", params: { category: "backend", seniority: "junior" } },
    { name: "backend, junior titles", params: { q: JUNIOR_TITLES, category: "backend" } },
    { name: "full-stack, junior", params: { category: "fullstack", seniority: "junior" } },
    { name: "full-stack, junior titles", params: { q: JUNIOR_TITLES, category: "fullstack" } },
    { name: "software engineering, junior", params: { category: "software_engineering", seniority: "junior" } },
    { name: "software engineering, junior titles", params: { q: JUNIOR_TITLES, category: "software_engineering" } },
    // freehire's AI engineering category, apart from backend and software engineering.
    { name: "AI engineering, junior", params: { category: "ai_engineering", seniority: "junior" } },
    { name: "AI engineering, junior titles", params: { q: JUNIOR_TITLES, category: "ai_engineering" } },
    // Developer titles in any category: freehire files many under frontend, mobile or none of its categories.
    { name: "developer, junior", params: { q: "title:developer", seniority: "junior" } },
    { name: "graduate programmes", params: { q: GRADUATE_TITLES } },
    { name: "remote, junior", params: { category: ["backend", "fullstack", "ai_engineering"], seniority: "junior", ...REMOTE } },
    { name: "remote, junior titles", params: { q: JUNIOR_TITLES, category: ["backend", "fullstack", "ai_engineering"], ...REMOTE } },
  ],
  linkedin: {
    keywords: '(junior OR graduate OR "entry level" OR "new grad") AND ("software engineer" OR developer OR backend OR "full stack")',
    perCollect: 8,
  },
};

const FIRST = ["nl", "de", "ie", "be", "lu", "gb", "qa", "ae"];
const THEN = ["es", "pt", "se", "dk", "fi", "no", "ch", "at", "fr", "pl", "cz", "ee"];
const country = (code: string): ListPlace => ({ kind: "country", code, ...(["nl", "es", "de"].includes(code) ? { focus: true } : {}) });

/** One long list: Europe, two Gulf countries, a city and remote jobs, with three focus countries. */
export const europeLists: LocationList[] = [
  {
    id: "my-places",
    name: "My places",
    active: true,
    places: [...FIRST.map(country), { kind: "city", name: "Vancouver", country: "ca" }, ...THEN.map(country), ...EUROPE.filter((c) => !FIRST.includes(c) && !THEN.includes(c)).map(country)],
    remote: true,
  },
];
