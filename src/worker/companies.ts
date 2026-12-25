/**
 * The "companies" run: finds up to companiesPerRun new companies, in one country or in all the countries of your
 * location lists that are on. The employers of your own jobs come first and are free; then, unless you asked for those
 * only, one AI request finds others: companies it knows ("quick"), companies a web search shows ("web"), or names
 * shortlisted from a sponsor register ("register", the Netherlands and the UK). A named company is added only when its
 * home page loads and names it. In those two countries every new one is matched with the register, which is read again
 * first when the app's copy is old. Research of the new ones follows by itself (src/worker/research.ts).
 * The "register" run only reads a register again.
 */
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import { isTech, mayNeedSponsor } from "@/candidate/words";
import type { ClaudeRunner } from "@/claude/cli";
import { FIND_WAYS, FindAnswer, findPrompt, findSystem } from "@/companies/find-prompt";
import { shortlistPrompt, shortlistSample, shortlistSystem, ShortlistAnswer } from "@/companies/prompt";
import { fetchRegister, matchKey, REGISTERS, type Fetcher } from "@/companies/registers";
import { checkHome } from "@/companies/site";
import { siteOf } from "@/contacts/check";
import type { AppDb } from "@/db/client";
import { addCompanies, isAgency, jobCandidates, knownKeys, listCompanies, markSeen, spread, unseenSponsors, type NewCompany } from "@/db/companies";
import { notify } from "@/db/notifications";
import { queueRun } from "@/db/runs";
import { companies, isRegisterCountry, REGISTER_COUNTRIES, type RegisterCountry } from "@/db/schema";
import { autoOn, getSetting } from "@/db/settings";
import { registerStale, saveRegister, sponsorMatch } from "@/db/sponsors";
import { plural } from "@/lib/format";
import { inGroups } from "@/lib/groups";
import { Pacer } from "@/lib/pacer";
import { countryInText } from "@/lib/places";
import { focusCountries, listCountries } from "@/sources/locations";
import type { Handler } from "./loop";

export const CompanyParams = z.object({
  /** A country's two-letter code, or null for every country of your lists. */
  country: z.string().regex(/^[a-z]{2}$/).nullable().default(null),
  how: z.enum(FIND_WAYS).default("quick"),
});
const RegisterParams = z.object({ country: z.enum(REGISTER_COUNTRIES) });

/** With an AI search, your jobs' employers take at most this share of the places: the rest are new to you. */
const JOBS_SHARE = 0.4;
/** An employer goes before the others when one of its jobs scored this much. */
const GOOD_SCORE = 60;
/** Companies asked for beyond the places left: some have no site, or you know them already. */
const EXTRA = 6;
/** Home pages opened at once, each on another site. */
const AT_ONCE = 5;

/** Reads a register from its site and keeps it. Returns how many sponsors it lists. */
async function refresh(db: AppDb, country: RegisterCountry, fetcher?: Fetcher): Promise<number> {
  const reading = await fetchRegister(country, fetcher);
  saveRegister(db, country, reading);
  return reading.sponsors.length;
}

export function registerHandler(fetcher?: Fetcher): Handler {
  return async ({ db, run, progress }) => {
    const { country } = RegisterParams.parse(run.params);
    progress(0, null, `Reading the ${REGISTERS[country].name}`);
    const n = await refresh(db, country, fetcher);
    return `${REGISTERS[country].name}: ${n.toLocaleString("en-GB")} sponsors`;
  };
}

/** What the register says about a company, in the countries that have one. */
function onRegister(db: AppDb, country: string, name: string): Pick<NewCompany, "sponsor" | "registerName" | "registerNumber" | "town"> {
  const match = isRegisterCountry(country) ? sponsorMatch(db, country, name) : null;
  return { sponsor: match?.sponsor ?? "unknown", registerName: match?.name ?? null, registerNumber: match?.number ?? null, town: match?.town ?? null };
}

export interface CompaniesDeps {
  runner?: ClaudeRunner;
  /** Reads the registers and the home pages. */
  fetcher?: typeof fetch;
  random?: () => number;
  /** The gap between two requests to one site; tests make it 0. */
  gapMs?: number;
}

export function companiesHandler(deps: CompaniesDeps = {}): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const { country, how } = CompanyParams.parse(run.params);
    const lists = getSetting(db, "locationLists");
    const countries = country ? [country] : listCountries(lists);
    if (!countries.length) throw new Error("Your location lists name no country: add one in Settings, Search, or pick a country for this search.");
    const focus = country ? [country] : focusCountries(lists);
    const candidate = candidateOf(db);
    const prefs = getSetting(db, "companyPrefs");
    const most = getSetting(db, "companiesPerRun");
    const model = getSetting(db, "companyModel");
    const effort = getSetting(db, "companyEffort") ?? undefined;
    const notes: string[] = [];

    // A register that can't be read stops only the search that needs it.
    for (const c of countries.filter(isRegisterCountry)) {
      if (!registerStale(db, c) || (how !== "register" && !mayNeedSponsor(candidate))) continue;
      progress(0, most, `Reading the ${REGISTERS[c].name}`);
      try {
        notes.push(`${REGISTERS[c].name} read again: ${(await refresh(db, c, deps.fetcher)).toLocaleString("en-GB")} sponsors`);
      } catch (err) {
        if (how === "register") throw err;
        notes.push(`${REGISTERS[c].name} not read: ${(err as Error).message.replace(/\.$/, "")}`);
      }
    }

    // Your own jobs' employers first: they hire in your field already, and cost nothing.
    progress(0, most, "Looking through your jobs");
    const places = how === "jobs" ? most : Math.max(1, Math.floor(most * JOBS_SHARE));
    const employers = jobCandidates(db, countries);
    // A fair share for the focus countries, but not of employers whose jobs fit you badly while better ones wait elsewhere.
    const good = spread(employers.filter((c) => (c.best ?? 0) >= GOOD_SCORE), focus, places);
    const fromJobs = [...good, ...spread(employers.filter((c) => (c.best ?? 0) < GOOD_SCORE), focus, places - good.length)];
    const jobsAdded = addCompanies(
      db,
      fromJobs.map((c) => ({ country: c.country, name: c.name, key: c.key, source: "jobs" as const, ...onRegister(db, c.country, c.name), runId: run.id })),
    );
    const parts = [`${jobsAdded} from your jobs`];

    let added = jobsAdded;
    const want = most - jobsAdded;
    if (how === "register" && want > 0 && !stopWanted()) {
      const from = countries.find(isRegisterCountry);
      if (!from) throw new Error("Only the Netherlands and the UK have a sponsor register the app reads: pick one of them, or another way to search.");
      progress(added, most, "The AI shortlists employers from the register");
      const sample = shortlistSample(unseenSponsors(db, from), undefined, deps.random, isTech(candidate));
      if (sample.length) {
        const answer = await askAI(
          db,
          { task: "company", purpose: "company-shortlist", system: shortlistSystem(candidate, prefs), prompt: shortlistPrompt(REGISTERS[from].country, sample, want), schema: ShortlistAnswer, model, effort, runId: run.id },
          deps.runner,
        );
        // Shown once is enough, picked or not: the next search gets other names.
        markSeen(db, from, sample.map((s) => s.key));
        const picks = [...new Map(answer.picks.filter((p) => p.n >= 1 && p.n <= sample.length).map((p) => [p.n, p])).values()].slice(0, want);
        const listed = addCompanies(
          db,
          picks.map((p) => {
            const s = sample[p.n - 1];
            return { country: from, name: s.name, key: s.key, source: "register" as const, sponsor: "register" as const, registerName: s.name, registerNumber: s.number, town: s.town, why: p.why.trim().slice(0, 200) || null, runId: run.id };
          }),
        );
        added += listed;
        parts.push(`${listed} shortlisted from the register`);
      } else parts.push("No register names left to shortlist");
    }

    if ((how === "quick" || how === "web") && want > 0 && !stopWanted()) {
      const web = how === "web";
      progress(added, most, web ? "Searching the web for employers" : "The AI names employers it knows");
      const known = listCompanies(db).filter((c) => countries.includes(c.country)).map((c) => c.name);
      const answer = await askAI(
        db,
        {
          // A web search runs where the contact search does: only Claude can.
          task: web ? "contact" : "company",
          purpose: web ? "company-web" : "company-find",
          system: findSystem(candidate, prefs, web),
          prompt: findPrompt({ countries, focus, known, want: want + EXTRA }),
          schema: FindAnswer,
          model: web ? getSetting(db, "contactModel") : model,
          effort: web ? (getSetting(db, "contactEffort") ?? undefined) : effort,
          webSearch: web || undefined,
          runId: run.id,
        },
        deps.runner,
      );

      // One you have already, an agency, another country or no address: out before any page is opened.
      const taken = knownKeys(db);
      const named = answer.companies.flatMap((c) => {
        const name = c.name.trim();
        const key = matchKey(name);
        const at = c.country.trim().toLowerCase();
        const site = siteOf(c.domain);
        if (!key || !site || !countries.includes(at) || taken.has(key) || isAgency(name)) return [];
        taken.add(key);
        return [{ ...c, name, key, country: at, site }];
      });
      let looked = 0;
      let kept = 0;
      let unconfirmed = 0;
      for (const group of inGroups(named, AT_ONCE)) {
        if (kept >= want || stopWanted()) break;
        progress(added + kept, most, `Checking their sites: ${looked} of ${named.length}`);
        const homes = await Promise.all(group.map((c) => checkHome(c.name, c.site, deps.fetcher ?? fetch, new Pacer(deps.gapMs ?? 1000, 0))));
        looked += group.length;
        unconfirmed += homes.filter((ok) => !ok).length;
        const real = group.filter((_, i) => homes[i]).slice(0, want - kept);
        kept += addCompanies(
          db,
          real.map((c) => ({
            country: c.country, name: c.name, key: c.key, source: web ? ("web" as const) : ("ai" as const), ...onRegister(db, c.country, c.name),
            website: c.site, websiteChecked: true, size: c.size === "unknown" ? null : c.size, why: c.why.trim().slice(0, 200) || null, runId: run.id,
          })),
        );
      }
      added += kept;
      parts.push(`${kept} ${web ? "from the web" : "named by the AI"}${unconfirmed ? ` (${unconfirmed} left out: no site that names them)` : ""}`);
    }
    progress(added, most, "Done");

    // Research follows by itself when the automatic research is on, as the fit check can follow a collect: under the daily cap.
    const fresh = db.select({ id: companies.id }).from(companies).where(and(eq(companies.runId, run.id), isNull(companies.researchedAt))).all();
    if (fresh.length && autoOn(db, "research")) {
      queueRun(db, "research", { companyIds: fresh.map((c) => c.id), auto: true });
      notes.push("Research queued");
    }
    if (added) {
      notify(db, {
        kind: "companies",
        title: `${plural(added, "company", "companies")} found${country ? ` in ${countryInText(country)}` : ""}`,
        body: parts.join(", "),
        href: country ? `/companies?country=${country}` : "/companies",
      });
    }
    return [...parts, ...notes].join(". ");
  };
}
