/** Who the search is for, from the settings: what you saved under "What you want", or nobody in particular. */
import type { AppDb } from "@/db/client";
import { getSetting } from "@/db/settings";
import { NOT_SAVED, type Candidate } from "./words";

export const candidateOf = (db: AppDb): Candidate => getSetting(db, "jobPrefs") ?? NOT_SAVED;
