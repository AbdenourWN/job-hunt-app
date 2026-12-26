/**
 * Saving what you want: the freehire searches are built from your titles, levels and categories, with remote
 * twins when your places count remote jobs. Run again when your places change, so the remote ones follow.
 */
import type { AppDb } from "@/db/client";
import { activePlaces, getSetting, setSetting } from "@/db/settings";
import { freehireSearchesFor, type JobPrefs } from "./plan";

/** Saves your wants and the searches they make. Keywords left out keep LinkedIn's current ones. */
export function applyPlan(db: AppDb, prefs: JobPrefs, keywords?: string) {
  const places = activePlaces(db);
  const searches = getSetting(db, "searches");
  setSetting(db, "searches", {
    ...searches,
    freehire: freehireSearchesFor(prefs, { on: places.remote, countries: [...places.countries, prefs.home] }),
    linkedin: { ...searches.linkedin, keywords: keywords ?? searches.linkedin.keywords },
  });
  setSetting(db, "jobPrefs", prefs);
  if (getSetting(db, "aboutDraft")) setSetting(db, "aboutDraft", null);
}

/** After your places change: rebuilds freehire's searches from your saved wants. Nothing when you have none (older installs keep theirs). */
export function rebuildSearches(db: AppDb) {
  const prefs = getSetting(db, "jobPrefs");
  if (prefs) applyPlan(db, prefs);
}
