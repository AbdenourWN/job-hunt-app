/**
 * Where your data is: the folder that holds data/ and private/. The desktop program gives its own in JOB_HUNT_HOME. The
 * browser version uses its project folder, until that folder's data moved in with the desktop version: a note left in
 * data/ then says where, so both versions show the same jobs.
 */
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** The note, inside the old data folder: {"home": "…"}. */
export const MOVED_NOTE = path.join("data", "moved-to.json");

/** What this folder's note says, or null without one. */
export function movedTo(folder: string): string | null {
  const note = path.join(/* turbopackIgnore: true */ folder, MOVED_NOTE);
  if (!existsSync(note)) return null;
  const { home } = JSON.parse(readFileSync(note, "utf8")) as { home?: unknown };
  if (typeof home !== "string" || !path.isAbsolute(home)) throw new Error(`${note} doesn't name a folder.`);
  return home;
}

let known: string | null = null;

/** The folder that holds data/ and private/. */
export function homeDir(): string {
  if (process.env.JOB_HUNT_HOME) return path.resolve(/* turbopackIgnore: true */ process.env.JOB_HUNT_HOME);
  if (known) return known;
  const moved = movedTo(process.cwd());
  // Going on with the old copy, or an empty one, would look as if your newest jobs were lost.
  if (moved && !existsSync(path.join(/* turbopackIgnore: true */ moved, "data", "job-hunt.db")))
    throw new Error(`Your data moved to ${moved}, and it isn't there now. Put that folder back, or delete ${path.join(process.cwd(), MOVED_NOTE)} to use this folder's older copy.`);
  return (known = moved ?? process.cwd());
}

export const homePath = (...parts: string[]) =>
  // Without the note, a desktop build would pack every file in the project folder, your data included.
  path.join(/* turbopackIgnore: true */ homeDir(), ...parts);

/** Where the desktop version keeps its data on this computer (Electron's folder for "Job Hunt"). */
export function desktopHome(env: NodeJS.ProcessEnv = process.env): string {
  const base = process.platform === "win32" ? (env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming")) : (env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"));
  return path.join(base, "Job Hunt", "workspace");
}
