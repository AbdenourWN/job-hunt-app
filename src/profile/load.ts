/**
 * Your profile summary (private/profile.md) and CV lines (private/cv.json): everything Claude is told
 * about you. They are read fresh each time, so an edit counts at once, and checked before use.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Cv } from "./cv";
import { homePath } from "@/lib/home";

/** Where your files live. JOB_HUNT_PRIVATE can point elsewhere (the tests use a temporary folder). */
export const privateDir = () => process.env.JOB_HUNT_PRIVATE ?? homePath("private");

/** A problem with your files, worded for you: which file, and what to fix. */
export class ProfileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileError";
  }
}

function read(file: string): string {
  try {
    return readFileSync(path.join(privateDir(), file), "utf8");
  } catch {
    throw new ProfileError(`private/${file} is missing. It belongs in ${privateDir()}.`);
  }
}

/** The profile summary, as Claude will read it. */
export function loadProfile(): string {
  const text = read("profile.md").trim();
  if (!text) throw new ProfileError("private/profile.md is empty.");
  return text;
}

/** Your detailed resume's file, for Tailored mode. */
export const DETAILED_FILE = "cv-detailed.json";
export const hasDetailedCv = () => existsSync(path.join(privateDir(), DETAILED_FILE));

/** What your detailed resume takes from your CV: your name, headline and contact details are kept in one place. */
export const headerOf = (cv: Cv) => ({ name: cv.name, signAs: cv.signAs, headline: cv.headline, contact: cv.contact });

/** Your detailed resume, under your CV's name, headline and contact details. */
export const loadDetailedCv = (): Cv => ({ ...loadCv(DETAILED_FILE), ...headerOf(loadCv()) });

/** The CV lines, checked against the CV shape. */
export function loadCv(file = "cv.json"): Cv {
  let json: unknown;
  try {
    json = JSON.parse(read(file));
  } catch (err) {
    if (err instanceof ProfileError) throw err;
    throw new ProfileError(`private/${file} is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = Cv.safeParse(json);
  if (!parsed.success) throw new ProfileError(`private/${file} has a problem:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
