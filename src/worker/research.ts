/**
 * The "research" run. First what is free: each company's website (from your contact searches, its jobs' links, or the
 * AI's knowledge, checked on the home page), its own pages and its job board. A company whose pages show no sign of
 * your field stops there, with a note: only the others go into a paid request, 5 at a time, for what it does, whether
 * it employs people in your field and its fit score. "Research it" on a company's own page skips that test (`anyway`).
 * Everything is saved as it comes, so a run cut short (a stop, your usage limit, the daily cap) carries on with the
 * companies not done yet. "What people say" follows by itself for the ones in your field (src/worker/opinions.ts).
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { fieldName, isTech, roleMatcher } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import { DOMAINS_SYSTEM, DomainsAnswer, domainsPrompt, RESEARCH_BATCH, ResearchAnswer, researchPrompt, researchSystem, toCompanyResearch, type ResearchCard } from "@/companies/research-prompt";
import { boardIn, boardName, readSite, showsField, sitesFromJobs, type Board, type SiteReading } from "@/companies/site";
import { siteOf } from "@/contacts/check";
import { contactSites, getCompany, jobsByCompany, saveResearch, saveSiteRead, saveWebsite, type Company, type CompanyJob } from "@/db/companies";
import { notify } from "@/db/notifications";
import { queueRun } from "@/db/runs";
import { autoOn, getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { inGroups } from "@/lib/groups";
import { Pacer } from "@/lib/pacer";
import { countryInText } from "@/lib/places";
import { loadProfile } from "@/profile/load";
import type { Handler } from "./loop";

export const ResearchParams = z.object({
  companyIds: z.array(z.number().int().positive()).min(1).max(500),
  auto: z.boolean().optional(),
  /** Pay for the research even when the site shows no sign of your field: you asked for this company. */
  anyway: z.boolean().optional(),
});

/** Companies whose websites one request asks for. */
const DOMAINS_BATCH = 25;

export interface ResearchDeps {
  runner?: ClaudeRunner;
  fetcher?: typeof fetch;
  /** The gap between two requests to one site; tests make it 0. */
  gapMs?: number;
}

interface Known {
  company: Company;
  jobs: CompanyJob[];
  board: Board | null;
  candidates: string[];
}

export function researchHandler(deps: ResearchDeps = {}): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const { companyIds, anyway } = ResearchParams.parse(run.params);
    // A company done since this run was queued stays done: a run that waited carries on with the rest.
    const since = (at: string | null) => !!at && at >= run.queuedAt;
    const todo = companyIds.map((id) => getCompany(db, id)).filter((c): c is Company => !!c && !since(c.researchedAt) && !since(c.siteReadAt));
    if (!todo.length) return "No companies to research";
    const fetcher = deps.fetcher ?? fetch;
    const candidate = candidateOf(db);
    const inField = roleMatcher(candidate);
    const model = getSetting(db, "companyModel");
    const effort = getSetting(db, "companyEffort") ?? undefined;
    const system = researchSystem(loadProfile(), candidate, getSetting(db, "companyPrefs"));
    const jobsOf = jobsByCompany(db);
    let done = 0;
    let quiet = 0;

    // Where each one's site may be: one you gave or the app checked, your contact searches, its jobs' links.
    progress(0, todo.length, "Finding their websites");
    const known: Known[] = todo.map((company) => {
      const jobs = jobsOf.at(company);
      const urls = jobs.flatMap((j) => j.urls);
      const found = [...contactSites(db, jobs.map((j) => j.id)), ...sitesFromJobs(company.name, urls)].map(siteOf).filter((s): s is string => !!s);
      return { company, jobs, board: urls.map(boardIn).find(Boolean) ?? null, candidates: company.website ? [company.website] : [...new Set(found)] };
    });

    // The AI names the sites of the ones without a lead, from what it knows; the home page check follows.
    const nameSites = async (ask: Known[]) => {
      const answer = await askAI(
        db,
        {
          task: "company", purpose: "company-domains",
          system: DOMAINS_SYSTEM,
          prompt: domainsPrompt(ask.map((k) => ({ name: k.company.name, country: countryInText(k.company.country), registerName: k.company.registerName }))),
          schema: DomainsAnswer,
          model,
          effort,
          runId: run.id,
        },
        deps.runner,
      );
      for (const s of answer.sites) {
        const site = siteOf(s.domain);
        if (site && ask[s.n - 1]) ask[s.n - 1].candidates.push(site);
      }
    };

    /** The paid part: what each one does and its fit, in one request. */
    const research = async (batch: { k: Known; reading: SiteReading }[]) => {
      progress(done + quiet, todo.length, "The AI reads their pages");
      const cards: ResearchCard[] = batch.map(({ k, reading }) => ({
        name: k.company.name,
        country: countryInText(k.company.country),
        website: reading.website,
        pages: reading.pages,
        roleCount: reading.roleCount,
        roles: reading.roles,
        jobs: k.jobs.map((job) => job.title),
      }));
      const answer = await askAI(db, { task: "company", purpose: "company-research", system, prompt: researchPrompt(cards), schema: ResearchAnswer, model, effort, runId: run.id }, deps.runner);
      const saved = new Set<number>();
      for (const a of answer.companies) {
        const one = batch[a.n - 1];
        if (!one || saved.has(a.n)) continue;
        saved.add(a.n);
        const { k, reading } = one;
        saveResearch(db, k.company.id, {
          ...toCompanyResearch(a, model),
          board: reading.board ? boardName(reading.board) : null,
          roles: reading.roles,
          roleCount: reading.roleCount,
          sponsorEvidence: reading.visa,
          note: reading.notes.join(". ") || null,
        });
        done++;
      }
    };

    const ready: { k: Known; reading: SiteReading }[] = [];
    for (const group of inGroups(known, DOMAINS_BATCH)) {
      if (stopWanted()) break;
      const ask = group.filter((k) => !k.candidates.length);
      if (ask.length) await nameSites(ask);
      // Sites are read 5 at once, each at its own pace: a second between two requests to the same one.
      for (const five of inGroups(group, RESEARCH_BATCH)) {
        if (stopWanted()) break;
        progress(done + quiet, todo.length, `Reading ${five.map((k) => k.company.name).join(", ")}`);
        const readings = await Promise.all(
          five.map((k) => readSite(k.company.name, k.candidates, { board: k.board, trusted: !!k.company.website && k.company.websiteChecked, fetcher, pacer: new Pacer(deps.gapMs ?? 1000, 0), inField })),
        );
        five.forEach((k, i) => {
          const reading = readings[i];
          if (reading.website && reading.website !== k.company.website) saveWebsite(db, k.company.id, reading.website, true);
          if (anyway || k.jobs.length || showsField(reading, candidate)) ready.push({ k, reading });
          else {
            const why = reading.pages.some((p) => p.text.trim()) ? `Nothing on its pages says it hires in ${fieldName(candidate)}` : "No page of its own to read";
            saveSiteRead(db, k.company.id, { board: reading.board ? boardName(reading.board) : null, roleCount: reading.roleCount, note: [why, ...reading.notes].join(". ") });
            quiet++;
          }
        });
        while (ready.length >= RESEARCH_BATCH && !stopWanted()) await research(ready.splice(0, RESEARCH_BATCH));
      }
    }
    if (ready.length && !stopWanted()) await research(ready.splice(0));
    progress(done + quiet, todo.length, "Done");

    const researched = todo.map((c) => getCompany(db, c.id)).filter((c): c is Company => !!c?.fit && !!c.researchedAt && c.researchedAt >= run.queuedAt);
    const best = researched.sort((a, b) => b.fit!.score - a.fit!.score)[0];
    if (best) notify(db, { kind: "companies", title: `${plural(researched.length, "company", "companies")} researched`, body: `Best fit: ${best.name} (${best.fit!.score})`, href: researched.length > 1 ? "/companies?sort=fit" : `/companies/${best.id}` });
    // What people say follows when it is on, for the ones in your field: a web search each, so not for a bakery.
    const worth = !autoOn(db, "opinions") ? [] : researched.filter((c) => c.devTeam === "yes" || c.devTeam === "likely").map((c) => c.id);
    if (worth.length) queueRun(db, "opinions", { companyIds: worth, auto: true });
    const missing = todo.length - done - quiet;
    const said = worth.length ? `. What people say queued for ${plural(worth.length, "company", "companies")} with ${isTech(candidate) ? "developers" : `people in ${fieldName(candidate)}`}` : "";
    const skipped = quiet ? `, ${quiet} not paid for: no sign of your field on ${quiet === 1 ? "its site" : "their sites"}` : "";
    return `${done} researched${skipped}${missing > 0 && !stopWanted() ? `, ${missing} missing from the AI's answer: press Research again` : ""}${said}`;
  };
}
