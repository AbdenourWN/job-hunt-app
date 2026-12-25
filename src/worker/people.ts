/**
 * The "people" run: finds people to write to at each company: its Team page and the public members of its GitHub
 * organisation (free), then one Claude web search for a recruiter, a leader and people in your field (src/companies/
 * people-prompt.ts). The contact checks keep a name only when the app finds it on the cited page, or mark it
 * unconfirmed when the source is a LinkedIn profile. The result replaces the company's last search, and a company
 * with someone found moves to "People found". Nothing is sent to anyone.
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { isTech } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import { githubMembers, readTeamPage } from "@/companies/people";
import { PeopleAnswer, peoplePrompt, peopleSystem } from "@/companies/people-prompt";
import { checkAnswer, pageReader } from "@/contacts/check";
import { addCompanyStep, getCompany, type Company } from "@/db/companies";
import { contactsOfCompany, saveContactSearch, type FoundPerson } from "@/db/contacts";
import { notify } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { Pacer } from "@/lib/pacer";
import { countryInText } from "@/lib/places";
import { normalize } from "@/lib/text";
import type { Handler } from "./loop";

export const PeopleParams = z.object({ companyIds: z.array(z.number().int().positive()).min(1).max(100) });

export interface PeopleDeps {
  runner?: ClaudeRunner;
  fetcher?: typeof fetch;
  /** The gap between two requests to one site; tests make it 0. */
  gapMs?: number;
}

export function peopleHandler(deps: PeopleDeps = {}): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const { companyIds } = PeopleParams.parse(run.params);
    // A company searched since this run was queued is done: a run that waited carries on with the rest.
    const todo = companyIds
      .map((id) => getCompany(db, id))
      .filter((c): c is Company => !!c && !((contactsOfCompany(db, c.id)?.search.createdAt ?? "") >= run.queuedAt));
    if (!todo.length) return "No companies to search";
    const fetcher = deps.fetcher ?? fetch;
    const sitePacer = new Pacer(deps.gapMs ?? 1000, 0);
    const githubPacer = new Pacer(deps.gapMs ?? 1000, 0);
    const candidate = candidateOf(db);
    let done = 0;
    let total = 0;

    for (const c of todo) {
      if (stopWanted()) break;
      progress(done, todo.length, `Looking for people at ${c.name}`);
      const team = c.website ? await readTeamPage(c.website, fetcher, sitePacer) : null;
      const github = isTech(candidate) ? await githubMembers(c.name, c.website, team?.htmls ?? [], fetcher, githubPacer, { waitForLimit: true }) : { people: [], note: null };

      progress(done, todo.length, `Searching the web for people at ${c.name}`);
      const answer = await askAI(
        db,
        {
          task: "contact", purpose: "company-people",
          system: peopleSystem(candidate),
          prompt: peoplePrompt({ name: c.name, country: countryInText(c.country), website: c.website, summary: c.summary, team: team?.text ? team : null }, new Date()),
          schema: PeopleAnswer,
          model: getSetting(db, "contactModel"),
          effort: getSetting(db, "contactEffort") ?? undefined,
          webSearch: true,
          runId: run.id,
        },
        deps.runner,
      );

      progress(done, todo.length, `Checking the people found at ${c.name}`);
      const home = c.website ? `https://${c.website}/` : "";
      const found = await checkAnswer({ ...answer, website: c.website }, { company: c.name, url: home, description: null, details: {} }, pageReader(fetcher, deps.gapMs));
      const about = new Map(answer.people.map((p) => [normalize(p.name), p.about.trim() || null]));
      const people: FoundPerson[] = found.people.map((p) => ({ ...p, about: about.get(normalize(p.name)) ?? null }));
      for (const g of github.people) if (!people.some((p) => normalize(p.name) === normalize(g.name))) people.push(g);

      saveContactSearch(db, { companyId: c.id }, run.id, { ...found, website: found.website ?? c.website, websiteChecked: found.websiteChecked || c.websiteChecked, people }, [answer.notes.trim(), github.note].filter(Boolean).join(" ") || null);
      if (people.length && (c.stage === "found" || c.stage === "researched")) addCompanyStep(db, c.id, { stage: "people", note: null });
      total += people.length;
      done++;
      if (todo.length === 1)
        notify(db, {
          kind: "contacts",
          title: people.length ? `${plural(people.length, "person", "people")} to write to at ${c.name}` : `Nobody found at ${c.name}`,
          body: people.length ? people.map((p) => p.name).join(", ") : "The search confirmed no one. You can search LinkedIn yourself from the company page.",
          href: `/companies/${c.id}#people`,
          key: `people:${run.id}`,
        });
    }
    progress(done, todo.length, "Done");
    if (todo.length > 1 && done) notify(db, { kind: "contacts", title: `People found at ${plural(done, "company", "companies")}`, body: `${plural(total, "person", "people")} to write to`, href: "/companies?stage=people", key: `people:${run.id}` });
    return `${plural(done, "company", "companies")} searched: ${plural(total, "person", "people")} found`;
  };
}
