/**
 * Sites to skip (Settings → Search): job sites whose jobs a collect never saves, by name ("whatjobs"). The
 * name is a site's own part of its address, so "whatjobs" covers uk.whatjobs.com, es.whatjobs.com and the rest.
 */

/** A site's name from what you type: "https://uk.whatjobs.com/jobs" → "whatjobs", "Adzuna" → "adzuna". Null when it isn't one. */
export function siteName(input: string): string | null {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]
    .replace(/^www\./, "");
  const labels = host.split(".").filter(Boolean);
  if (!labels.length) return null;
  // "jobs.example.co.uk": the name is before the country's "co.uk", not "co".
  const tail = labels.length >= 3 && ["co", "com", "org", "net", "ac", "gov"].includes(labels.at(-2)!) ? 2 : 1;
  const name = labels.length > 1 ? labels[Math.max(labels.length - 1 - tail, 0)] : labels[0];
  return /^[a-z0-9-]{2,40}$/.test(name) ? name : null;
}

/**
 * The skipped site a job is from, if it is from one: by its link ("https://it.whatjobs.com/x" with ["whatjobs"] gives
 * "whatjobs"), or by the site freehire names for it ("whatjobs-nl"), as a freehire redirect link doesn't show it.
 */
export function skippedSite(url: string, sites: string[], site?: string): string | null {
  const named = site?.toLowerCase();
  const bySite = named ? sites.find((s) => named === s || named.startsWith(`${s}-`)) : undefined;
  if (bySite) return bySite;
  let labels: string[];
  try {
    labels = new URL(url).hostname.toLowerCase().split(".");
  } catch {
    return null;
  }
  return sites.find((s) => labels.includes(s)) ?? null;
}
