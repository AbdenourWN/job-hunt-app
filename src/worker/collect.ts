/**
 * The "collect" run: the freehire searches, then LinkedIn: each focus country of your lists, several pages
 * deep, then this collect's turn of the other places (so a job on both keeps freehire's posting text). Jobs
 * from sites you skip are never saved, and the ones you have are dropped first. New jobs are saved as "new";
 * known ones only get "last seen" updated. When it found new jobs, it queues a "check" run for them.
 */
import { dropFromSkippedSites, saveFound } from "@/db/jobs";
import { linkedInStopped, notify } from "@/db/notifications";
import { queueOnce } from "@/db/runs";
import { getSetting, setSetting } from "@/db/settings";
import { Pacer } from "@/lib/pacer";
import { countryName } from "@/lib/places";
import { skippedSite } from "@/lib/sites";
import { candidateOf } from "@/candidate/candidate";
import { unspokenPostings } from "@/checks/rules";
import { searchFreehire } from "@/sources/freehire";
import { focusCountries, freehireSearches, linkedInPlaces } from "@/sources/locations";
import { linkedInPacer, LinkedInBlocked, RETRY_WAITS, searchLinkedIn } from "@/sources/linkedin";
import { DEFAULT_SEARCHES } from "@/sources/searches";
import type { FoundJob } from "@/sources/types";
import type { Handler } from "./loop";

export interface SourceDeps {
  fetcher: typeof fetch;
  linkedInPacer: Pacer;
  /** Spaces out freehire's requests: a collect asks it for many pages. */
  freehirePacer: Pacer;
  /** The waits before retrying LinkedIn after a 429; the tests make them 0. */
  linkedInWaits: number[];
}

export const sourceDefaults: SourceDeps = { fetcher: fetch, linkedInPacer, freehirePacer: new Pacer(500), linkedInWaits: RETRY_WAITS };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** This collect's LinkedIn locations: `perCollect` of them, starting where the last collect stopped. */
function linkedInTurn(locations: string[], perCollect: number, next: number): string[] {
  if (!locations.length) return [];
  return Array.from({ length: Math.min(perCollect, locations.length) }, (_, i) => locations[(next + i) % locations.length]);
}

export function collectHandler(deps: SourceDeps = sourceDefaults): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const searches = getSetting(db, "searches");
    // Where to search: the places of your location lists that are on, the focus countries deeper.
    const lists = getSetting(db, "locationLists");
    const skip = getSetting(db, "skipSites");
    const focusPages = getSetting(db, "focusPages");
    const freehire = freehireSearches(searches.freehire, lists, { unstated: getSetting(db, "focusUnstated") });
    // LinkedIn only when you switched it on.
    const linkedInOn = getSetting(db, "linkedInOn");
    const { focus, others } = linkedInOn ? linkedInPlaces(lists) : { focus: [], others: [] };
    const { keywords } = searches.linkedin;
    let next = getSetting(db, "linkedinNext") % Math.max(others.length, 1);
    const turn = linkedInTurn(others, searches.linkedin.perCollect ?? DEFAULT_SEARCHES.linkedin.perCollect, next);
    // At most: a focus country stops sooner at its last page, or when pages bring nothing new.
    const total = freehire.length + focus.length * focusPages + turn.length;
    let done = 0;
    let found = 0;
    let skipped = 0;
    let asked = 0;
    const fresh: FoundJob[] = [];
    const failed: string[] = [];
    let blocked = null as string | null;

    const dropped = dropFromSkippedSites(db, skip);

    /** Saves a search's jobs, leaving out the sites you skip. Returns how many were new. */
    const save = (jobs: FoundJob[]) => {
      let added = 0;
      for (const job of jobs) {
        if (skippedSite(job.url, skip, job.details.site)) {
          skipped++;
          continue;
        }
        found++;
        if (saveFound(db, job, run.id)) {
          fresh.push(job);
          added++;
        }
      }
      return added;
    };

    const notIn = unspokenPostings(candidateOf(db));
    for (const search of freehire) {
      if (stopWanted()) break;
      progress(done, total, `freehire: ${search.name}`);
      asked++;
      try {
        save(await searchFreehire(search, searches.days, deps.fetcher, { pages: search.pages, skip, notIn, pacer: deps.freehirePacer }));
      } catch (err) {
        failed.push(`freehire "${search.name}": ${(err as Error).message}`);
      }
      done++;
    }

    /** One LinkedIn page, or null when it failed or LinkedIn wants the app to stop (then the rest of LinkedIn waits). */
    const linkedInPage = async (location: string, page: number): Promise<FoundJob[] | null> => {
      await deps.linkedInPacer.wait();
      asked++;
      try {
        return await searchLinkedIn(keywords, location, searches.days, deps.fetcher, deps.linkedInWaits, page);
      } catch (err) {
        if (err instanceof LinkedInBlocked) blocked = err.message;
        else failed.push(`LinkedIn "${location}"${page ? ` page ${page + 1}` : ""}: ${(err as Error).message}`);
        return null;
      }
    };

    // Focus countries, every collect: page after page (newest first), until the last page or two pages in a row with nothing new.
    const deep: string[] = [];
    for (const location of focus) {
      let quiet = 0;
      let read = 0;
      for (let page = 0; page < focusPages; page++) {
        if (stopWanted() || blocked) break;
        progress(done, total, `LinkedIn: ${location}, page ${page + 1}`);
        const jobs = await linkedInPage(location, page);
        done++;
        if (!jobs) break;
        read++;
        quiet = save(jobs) ? 0 : quiet + 1;
        if (!jobs.length || quiet === 2) break;
      }
      if (read) deep.push(`${location} ${plural(read, "page")}`);
    }

    let searched = 0;
    for (const location of turn) {
      if (stopWanted() || blocked) break;
      progress(done, total, `LinkedIn: ${location}`);
      const jobs = await linkedInPage(location, 0);
      if (jobs) {
        save(jobs);
        searched++;
      }
      // A location LinkedIn refused is tried first next time.
      if (!blocked) next = (next + 1) % others.length;
      done++;
    }
    if (others.length) setSetting(db, "linkedinNext", next);
    progress(total, total, "Done");

    // Check the new jobs next, unless a check is already waiting.
    if (fresh.length > 0) queueOnce(db, "check");

    const parts = [`${plural(fresh.length, "new job")} (${found} found)`];
    const codes = focusCountries(lists);
    const inFocus = codes.map((c) => `${countryName(c)} ${fresh.filter((j) => j.countries.includes(c)).length}`).join(", ");
    if (codes.length) parts.push(`New in your focus countries: ${inFocus}`);
    if (fresh.length) notify(db, { kind: "jobs", title: plural(fresh.length, "new job"), body: codes.length ? inFocus : null, href: "/?found=last" });
    if (blocked) linkedInStopped(db, "The rest of LinkedIn waits for the next collect.");
    if (deep.length) parts.push(`LinkedIn focus: ${deep.join(", ")}`);
    if (turn.length) {
      parts.push(`LinkedIn: ${searched} of ${others.length} ${focus.length ? "other places" : "locations"} searched${searched ? ` (${turn.slice(0, searched).join(", ")})` : ""}`);
    }
    if (!linkedInOn) parts.push("LinkedIn is off");
    if (skipped || dropped) parts.push(`Sites you skip: ${plural(skipped, "job")} left out${dropped ? `, ${dropped} you had dropped` : ""}`);
    if (failed.length) parts.push(`${plural(failed.length, "search")} failed: ${failed.join("; ")}`);
    if (blocked) parts.push(`${blocked}, so the rest of LinkedIn waits for the next collect`);
    if (asked > 0 && failed.length === asked) throw new Error(parts.join(". "));
    return parts.join(". ");
  };
}
