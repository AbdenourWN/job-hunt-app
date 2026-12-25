import type { JobDetails, WorkMode } from "@/db/schema";

/** The searches, and "web": a job you pasted the link of from any other site. */
export type SourceName = "freehire" | "linkedin" | "web";

/** A job as a source found it, before it is saved. */
export interface FoundJob {
  source: SourceName;
  /** The source's own id: a freehire slug, a LinkedIn job id. */
  sourceId: string;
  url: string;
  title: string;
  company: string;
  location: string | null;
  /** Two-letter country codes, lowercase. */
  countries: string[];
  cities: string[];
  workMode: WorkMode | null;
  seniority: string | null;
  postedAt: string | null;
  /** The posting text, when the search gives it (freehire does, LinkedIn needs a page fetch). */
  description: string | null;
  details: JobDetails;
}

/** The searches a collect runs. A setting, so a Search screen can change it later. */
export interface Searches {
  /** Only jobs posted in the last this many days. */
  days: number;
  /**
   * freehire searches: a name for the progress line and the API's own query parameters. Their places come from
   * your location lists (src/sources/locations.ts); the remote ones (work_mode: remote) keep their own.
   */
  freehire: { name: string; params: Record<string, string | string[]> }[];
  /**
   * One LinkedIn search per place of your location lists, all with the same keywords. Each collect searches
   * `perCollect` of them, carrying on from where the last collect stopped, so all are covered in turn.
   */
  linkedin: { keywords: string; perCollect: number };
}
