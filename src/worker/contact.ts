/**
 * The "contact" run: finds people you could write to about one application you sent, as the company people search
 * does (src/worker/people.ts): the company's team page and up to two public members of its GitHub organisation
 * (free), and one Claude request that may search the web (nothing else) for a recruiter, the hiring manager or a
 * leader, and developers. The checks keep only what the app can confirm (src/contacts/check.ts); the result
 * replaces the application's last search. Nothing is sent to anyone: writing to them is yours.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import { githubMembers, readTeamPage } from "@/companies/people";
import { matchKey } from "@/companies/registers";
import { namesCompany, sitesFromJobs } from "@/companies/site";
import { checkAnswer, pageReader, siteOf } from "@/contacts/check";
import { contactSystem, ContactAnswer, contactPrompt } from "@/contacts/prompt";
import { applicationOf } from "@/db/applications";
import type { AppDb } from "@/db/client";
import { contactsOf, saveContactSearch, type FoundPerson } from "@/db/contacts";
import type { Job } from "@/db/jobs";
import { notify } from "@/db/notifications";
import { companies } from "@/db/schema";
import { getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { Pacer } from "@/lib/pacer";
import { normalize } from "@/lib/text";
import type { Handler } from "./loop";

export const ContactParams = z.object({ jobId: z.number().int().positive() });

export interface ContactDeps {
  runner?: ClaudeRunner;
  /** What opens the pages Claude cites, the company's site and GitHub; the tests pass a fake. */
  fetcher?: typeof fetch;
  /** Time between two pages, in ms. */
  gapMs?: number;
}

/** Whether an application can have a contact search: you sent it and it isn't rejected. */
const searchable = (stage: string | undefined) => !!stage && stage !== "rejected";

/**
 * The company's site as the app already knows it: a company you track with the same name in the job's country, or
 * this application's last search when its home page named the company. Null when neither.
 */
function knownSite(db: AppDb, job: Job): string | null {
  // A job in many countries says nothing of where the company is.
  const countries = job.countries.length <= 2 ? job.countries : [];
  if (countries.length) {
    const tracked = db
      .select({ website: companies.website })
      .from(companies)
      .where(and(inArray(companies.country, countries), eq(companies.key, matchKey(job.company)), isNotNull(companies.website)))
      .get();
    if (tracked?.website) return tracked.website;
  }
  const last = contactsOf(db, job.id)?.search;
  return last?.websiteChecked ? last.website : null;
}

export function contactHandler(deps: ContactDeps = {}): Handler {
  return async ({ db, run, progress }) => {
    const { jobId } = ContactParams.parse(run.params);
    const app = applicationOf(db, jobId);
    if (!app) throw new Error("Only an application you sent can have a contact search.");
    if (!searchable(app.stage)) throw new Error("That application was rejected: there's nobody to write to about it.");
    const { job } = app;
    const company = app.draft?.letter.company ?? job.company;
    const fetcher = deps.fetcher ?? fetch;
    const sitePacer = new Pacer(deps.gapMs ?? 1000, 0);
    const githubPacer = new Pacer(deps.gapMs ?? 1000, 0);
    const candidate = candidateOf(db);
    // For software work, up to two public members of the company's GitHub organisation. A spent hourly limit or an error skips them:
    // this search runs while you wait for it.
    const githubFor = (site: string | null, htmls: string[]) =>
      isTech(candidate) ? githubMembers(job.company, siteOf(site), htmls, fetcher, githubPacer, { waitForLimit: false }) : { people: [], note: null };

    // The company's site, when known or when its job links point to one named like it: its team page and GitHub, free.
    progress(0, 3, "Reading the company's site");
    let website = knownSite(db, job);
    let team = website ? await readTeamPage(website, fetcher, sitePacer) : null;
    if (!website) {
      for (const site of sitesFromJobs(job.company, [job.url, ...job.alsoAt.map((a) => a.url)])) {
        const read = await readTeamPage(site, fetcher, sitePacer);
        if (read && namesCompany(job.company, site, read.htmls[0])) {
          website = site;
          team = read;
          break;
        }
      }
    }
    let github = await githubFor(website, team?.htmls ?? []);

    progress(1, 3, "Searching the web");
    const answer = await askAI(
      db,
      {
        task: "contact", purpose: "contact",
        system: contactSystem(candidate),
        prompt: contactPrompt(job, new Date(), website ? { website, team: team?.text ? { url: team.url, text: team.text } : null } : null),
        schema: ContactAnswer,
        model: getSetting(db, "contactModel"),
        effort: getSetting(db, "contactEffort") ?? undefined,
        webSearch: true,
        runId: run.id,
      },
      deps.runner,
    );

    progress(2, 3, "Checking what it found");
    const found = await checkAnswer({ ...answer, website: answer.website ?? website }, job, pageReader(fetcher, deps.gapMs));
    // The web search found the site the app didn't know: its GitHub now.
    if (!website && found.website && found.websiteChecked) {
      const read = await readTeamPage(found.website, fetcher, sitePacer);
      github = await githubFor(found.website, read?.htmls ?? []);
    }
    const about = new Map(answer.people.map((p) => [normalize(p.name), p.about?.trim() || null]));
    const people: FoundPerson[] = found.people.map((p) => ({ ...p, about: about.get(normalize(p.name)) ?? null }));
    for (const g of github.people) if (!people.some((p) => normalize(p.name) === normalize(g.name))) people.push(g);

    // Rejected while Claude searched: keep nothing.
    if (!searchable(applicationOf(db, jobId)?.stage)) return "The application was rejected meanwhile: nothing kept";
    saveContactSearch(db, jobId, run.id, { ...found, people }, [answer.notes.trim(), github.note].filter(Boolean).join(" ") || null);
    progress(3, 3, "Done");

    const names = people.map((p) => p.name).join(", ");
    notify(db, {
      kind: "contacts",
      title: people.length ? `${plural(people.length, "person", "people")} to write to at ${company}` : `Nobody found at ${company}`,
      body: people.length ? names : "The search confirmed no one. You can search LinkedIn yourself from the application.",
      href: `/jobs/${jobId}#contacts`,
      key: `contacts:${run.id}`,
    });
    const parts = [people.length ? `${plural(people.length, "person", "people")} found: ${names}` : "Nobody found"];
    if (found.thrown.length) parts.push(`${found.thrown.length} thrown out by the checks`);
    return parts.join(". ");
  };
}
