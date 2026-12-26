/**
 * Bringing the browser version's data (or a backup) into the desktop version. It is copied and checked in a new folder
 * beside the data folder, and only then takes its place. The original is never changed, apart from a note that says
 * where the data lives now, so the browser version uses the same data from then on. What the desktop version had is
 * set aside under another name, never deleted.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import { dbAge } from "@/db/age";
import { MOVED_NOTE, movedTo } from "@/lib/home";
import { copyDatabase, copyFiles, filesIn } from "./copy";
import { holdData, openedBy } from "./lock";
import { noteSharing } from "./shared";

/** Why data can't be brought in, worded for you. */
export class CantBring extends Error {}

export interface Found {
  /** The folder that holds data/ and private/. */
  folder: string;
  jobs: number;
  drafts: number;
  hasCv: boolean;
  /** When something last happened in it. */
  lastUsed: string | null;
  /** The app's own project folder, which gets the note. A backup gets none. */
  project: boolean;
}

// What a browser downloads again by itself: most of the apply browser's size.
const CACHES = new Set([
  "Cache", "Code Cache", "GPUCache", "GrShaderCache", "ShaderCache", "GPUPersistentCache", "DawnWebGPUCache", "DawnGraphiteCache", "CacheStorage", "ScriptCache", "adblock_cache",
  "component_crx_cache", "extensions_crx_cache", "BrowserMetrics", "Crashpad", "DevToolsActivePort", "lockfile", "SingletonLock", "SingletonSocket", "SingletonCookie",
]);

const isProject = (folder: string) => {
  try {
    return (JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as { name?: string }).name === "job-hunt-app";
  } catch {
    return false;
  }
};
const same = (a: string, b: string) => path.relative(path.resolve(a), path.resolve(b)) === "";
const tables = (db: Database.Database) => db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").pluck().all() as string[];
const rows = (db: Database.Database) => Object.fromEntries(tables(db).map((t) => [t, db.prepare(`select count(*) from "${t}"`).pluck().get() as number]));

/** What a folder you picked holds: the project folder, its data folder or a backup. Throws CantBring with why it can't be used. */
export function look(picked: string, home: string): Found {
  const folder = [picked, ...(path.basename(picked) === "data" ? [path.dirname(picked)] : [])].find((f) => existsSync(path.join(f, "data", "job-hunt.db")));
  if (!folder) throw new CantBring("There's no Job Hunt data in that folder. Pick the folder where start.cmd is, or a backup.");
  if (same(folder, home)) throw new CantBring("That's the desktop version's own data already.");
  const moved = movedTo(folder);
  if (moved && !same(moved, home)) throw new CantBring(`That folder's data moved to ${moved}. Pick that one.`);
  if (moved && existsSync(path.join(home, "data", "job-hunt.db")) && countJobs(home)) throw new CantBring("That folder already uses the desktop version's data, so what it holds is the older copy.");
  const by = openedBy(folder);
  if (by) throw new CantBring(`Job Hunt is open ${by} with that data. Close it first, then try again.`);

  const db = new Database(path.join(folder, "data", "job-hunt.db"), { fileMustExist: true });
  try {
    if (!tables(db).includes("jobs")) throw new CantBring("The database in that folder isn't one of Job Hunt's.");
    if (dbAge(db) === "newer") throw new CantBring("That data was used by a newer version of Job Hunt. Update the desktop version first.");
    const count = (t: string) => db.prepare(`select count(*) from "${t}"`).pluck().get() as number;
    return {
      folder,
      jobs: count("jobs"),
      drafts: tables(db).includes("drafts") ? count("drafts") : 0,
      hasCv: existsSync(path.join(folder, "private", "cv.json")),
      lastUsed: (db.prepare("select max(queued_at) from runs").pluck().get() as string | null) ?? null,
      project: isProject(folder),
    };
  } finally {
    db.close();
  }
}

/** How many jobs a data folder has. */
export function countJobs(home: string): number {
  const file = path.join(home, "data", "job-hunt.db");
  if (!existsSync(file)) return 0;
  const db = new Database(file);
  try {
    return tables(db).includes("jobs") ? (db.prepare("select count(*) from jobs").pluck().get() as number) : 0;
  } finally {
    db.close();
  }
}

/** A name beside the data folder that nothing has yet. */
function beside(home: string, what: string, at: Date): string {
  const stamp = at.toISOString().slice(0, 19).replace("T", " ").replaceAll(":", ".");
  for (let i = 1; ; i++) {
    const name = `${home} ${what} ${stamp}${i > 1 ? ` ${i}` : ""}`;
    if (!existsSync(name)) return name;
  }
}

/** Copies the data in, checks it, and puts it in place. Returns where the data that was here before is, if there was any. */
export async function bringIn(picked: string, home: string, at = new Date()): Promise<{ found: Found; bytes: number; aside: string | null }> {
  const found = look(picked, home);
  const release = holdData(found.folder, 0); // so the browser version can't start and change it meanwhile
  const copy = beside(home, "copying", at);
  try {
    await mkdir(path.dirname(copy), { recursive: true });
    await mkdir(copy); // new: what a failure removes below is only ever this copy
    const source = new Database(path.join(found.folder, "data", "job-hunt.db"), { fileMustExist: true });
    try {
      const before = rows(source);
      await copyDatabase(source, path.join(copy, "data", "job-hunt.db"));
      const copied = new Database(path.join(copy, "data", "job-hunt.db"));
      const after = rows(copied);
      copied.close();
      if (JSON.stringify(before) !== JSON.stringify(after)) throw new CantBring("The data changed while it was copied. Close the browser version and try again.");
    } finally {
      source.close();
    }
    let { size: bytes } = await stat(path.join(copy, "data", "job-hunt.db"));
    const browsers = readdirSync(path.join(found.folder, "data")).filter((n) => /^apply-browser(-[a-z]+)?$/.test(n));
    for (const part of ["private", path.join("data", "drafts"), ...browsers.map((b) => path.join("data", b))]) {
      const from = path.join(found.folder, part);
      const files = await filesIn(from, browsers.includes(path.basename(part)) ? CACHES : undefined);
      try {
        bytes += await copyFiles(from, path.join(copy, part), files);
      } catch (err) {
        if (browsers.includes(path.basename(part)) && /^(EBUSY|EPERM|EACCES)$/.test((err as NodeJS.ErrnoException).code ?? "")) throw new CantBring("The browser that fills forms is open. Close its window, then try again.");
        throw err;
      }
    }
    await mkdir(path.join(copy, "private"), { recursive: true });

    // Two renames: nothing is copied over anything, and nothing is deleted.
    const aside = existsSync(home) ? beside(home, "before", at) : null;
    if (aside) renameSync(home, aside);
    try {
      renameSync(copy, home);
    } catch (err) {
      if (aside) renameSync(aside, home);
      throw err;
    }
    if (found.project) {
      const note = { home, movedAt: at.toISOString(), note: "Both versions of Job Hunt use the data in that folder now. What is here is the copy from before." };
      writeFileSync(path.join(found.folder, MOVED_NOTE), JSON.stringify(note, null, 2));
      noteSharing(home, found.folder);
    }
    return { found, bytes, aside };
  } catch (err) {
    await rm(copy, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  } finally {
    release();
  }
}

/** Points a new project folder at the data the desktop version already has. */
export async function shareDesktopData(project: string, home: string): Promise<void> {
  await readFile(path.join(home, "data", "job-hunt.db"));
  await mkdir(path.join(project, "data"), { recursive: true });
  writeFileSync(path.join(project, MOVED_NOTE), JSON.stringify({ home, movedAt: new Date().toISOString(), note: "Both versions of Job Hunt use the data in that folder." }, null, 2));
  noteSharing(home, project);
}
