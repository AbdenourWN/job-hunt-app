/**
 * What the desktop program's uninstaller asks and does with your data (desktop/installer.nsh). It never deletes a file
 * itself, apart from saved keys: what you chose is moved into one new folder, laid out like a backup, and the uninstaller
 * puts that folder in the Recycle Bin. Only the names below are touched, and never a link to somewhere else.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { BACKUP_FOLDER, defaultBackupFolder, folderProblem, listBackups, makeBackup, stamp } from "./backup";
import { openDb } from "@/db/client";
import { eraseKeys, GOOGLE_FILE, holdsKeys } from "./keys";
import { AlreadyOpen, holdData } from "./lock";
import { sharedBy } from "./shared";

export const PARTS = ["jobs", "cv", "keys", "signIns"] as const;
export type Part = (typeof PARTS)[number];

/** Why nothing was deleted, worded for you. */
export class CantRemove extends Error {}

/** The data folder, and the ones set aside when data was brought in. */
const HOME = /^workspace( (before|copying) \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d( \d+)?)?$/;
const DATABASE = /^job-hunt\.db(-wal|-shm|-journal)?$/;
const BROWSER = /^apply-browser(-[a-z]+)?$/;
/** What the program makes again by itself. It goes only when everything else does. */
const LEFTOVERS = new Set(["latex-cache", "desktop.log", "open.lock", "open.lock-journal", "open.json", "shared-with.json"]);
/** The window's own memory, beside the data folder: Chromium's names, and desktop.json. */
const WINDOW = new Set([
  "blob_storage", "Cache", "Code Cache", "Crashpad", "databases", "DawnGraphiteCache", "DawnWebGPUCache", "declarative_performance_observer.db", "declarative_performance_observer.db-journal",
  "desktop.json", "Dictionaries", "DIPS", "DIPS-shm", "DIPS-wal", "Extension State", "GPUCache", "GPUPersistentCache", "GrShaderCache", "IndexedDB", "Local State", "Local Storage", "lockfile", "logs",
  "Network", "Partitions", "Preferences", "Service Worker", "Session Storage", "ShaderCache", "Shared Dictionary", "SharedStorage", "SharedStorage-wal", "Trust Tokens", "Trust Tokens-journal", "WebStorage",
]);

const names = (folder: string) => (existsSync(folder) ? readdirSync(folder) : []);
const isLink = (at: string) => lstatSync(at).isSymbolicLink();
const plainFolder = (at: string) => existsSync(at) && !isLink(at) && statSync(at).isDirectory();
const homesIn = (root: string) => names(root).filter((n) => HOME.test(n) && plainFolder(path.join(root, n)));

/** The items of one part, by their path inside a data folder. Links, and anything inside a linked folder, are left out. */
function itemsOf(home: string, part: Part): string[] {
  const from = (folder: string, wanted: (name: string) => boolean) => (plainFolder(path.join(home, folder)) ? names(path.join(home, folder)).filter((n) => wanted(n) && !isLink(path.join(home, folder, n))).map((n) => path.join(folder, n)) : []);
  if (part === "jobs") return from("data", (n) => DATABASE.test(n) || n === "drafts" || n === "before-update");
  if (part === "cv") return from("private", (n) => n !== GOOGLE_FILE);
  if (part === "signIns") return from("data", (n) => BROWSER.test(n));
  return from("private", (n) => n === GOOGLE_FILE);
}

function sizeOf(at: string): number {
  const s = lstatSync(at);
  if (s.isSymbolicLink()) return 0;
  return s.isDirectory() ? names(at).reduce((sum, n) => sum + sizeOf(path.join(at, n)), 0) : s.size;
}

/** Every database of a data folder: the one in use and the copies made before updates. */
const databasesOf = (home: string) => {
  const older = path.join(home, "data", "before-update");
  return [path.join(home, "data", "job-hunt.db"), ...(plainFolder(older) ? names(older).filter((n) => n.endsWith(".db")).map((n) => path.join(older, n)) : [])].filter((f) => existsSync(f) && !isLink(f));
};

function read<T>(file: string, ask: (db: Database.Database) => T): T {
  const db = new Database(file, { fileMustExist: true, timeout: 5000 });
  try {
    return ask(db);
  } finally {
    db.close();
  }
}

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const size = (bytes: number) => (bytes < 1e6 ? "under 1 MB" : `${Math.round(bytes / 1e6).toLocaleString("en-US")} MB`);
const listing = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const day = (name: string, now: Date) => {
  const d = new Date(`${name.slice(9, 19)}T12:00:00`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
};

export interface Kept {
  has: Record<Part, boolean>;
  jobs: number;
  drafts: number;
  /** One line under each choice. */
  about: Record<Part, string>;
  backupFolder: string;
  /** The newest backup's day, or null. */
  lastBackup: string | null;
  /** The browser version uses this data too. */
  shared: boolean;
  /** All of it in one line. */
  everything: string;
}

/** What the program keeps on this computer. `root` is its folder in AppData. It changes nothing. */
export async function whatIsKept(root: string, now = new Date()): Promise<Kept> {
  const homes = homesIn(root).map((n) => path.join(root, n));
  const main = path.join(root, "workspace");
  const file = path.join(main, "data", "job-hunt.db");
  let [jobs, drafts] = [0, 0];
  let backupFolder: string | null = null;
  if (homes.includes(main) && existsSync(file))
    read(file, (db) => {
      const count = (t: string) => (db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(t) ? (db.prepare(`select count(*) from "${t}"`).pluck().get() as number) : 0);
      [jobs, drafts] = [count("jobs"), count("drafts")];
      const said = count("settings") ? (db.prepare("select value from settings where key = 'backup'").pluck().get() as string | undefined) : undefined;
      backupFolder = said ? ((JSON.parse(said) as { folder?: string | null }).folder ?? null) : null;
    });
  backupFolder ??= defaultBackupFolder();
  // A folder that can't be read counts as no backups. Making one there then says what is wrong.
  const backups = await listBackups(backupFolder).catch(() => []);
  const has = Object.fromEntries(PARTS.map((p) => [p, homes.some((h) => itemsOf(h, p).length > 0)])) as Record<Part, boolean>;
  has.keys ||= homes.some((h) => databasesOf(h).some((f) => read(f, holdsKeys)));
  const bytes = (part: Part) => homes.reduce((sum, h) => sum + itemsOf(h, part).reduce((s, i) => s + sizeOf(path.join(h, i)), 0), 0);
  const older = homes.length > (homes.includes(main) ? 1 : 0) ? ", with the older copies" : "";
  const held = (() => {
    try {
      return (JSON.parse(readFileSync(path.join(main, "data", "open.json"), "utf8")) as { by?: string }).by === "browser";
    } catch {
      return false;
    }
  })();
  return {
    has,
    jobs,
    drafts,
    about: {
      jobs: has.jobs ? `${plural(jobs, "job")} and ${plural(drafts, "draft")}, ${size(bytes("jobs"))}${older}` : "None here",
      cv: has.cv ? `Your resume details, ${size(bytes("cv"))}${older}` : "None here",
      keys: !has.keys ? "None here" : backups.length ? "Erased for good. Backups made earlier still have them." : "Erased for good, not kept in the Recycle Bin",
      signIns: has.signIns ? `You'd sign in to job sites again, ${size(bytes("signIns"))}` : "None here",
    },
    backupFolder,
    lastBackup: backups.length ? day(backups[0], now) : null,
    // `held`: the browser version was the last to open it, perhaps one from before the list.
    shared: sharedBy(main).length > 0 || held,
    everything: listing(PARTS.filter((p) => has[p]).map((p) => WORDS[p])),
  };
}

/** Makes a backup without the saved keys. It never removes an older one. */
export async function lastBackup(root: string, at = new Date()): Promise<string> {
  const home = path.join(root, "workspace");
  if (!plainFolder(home) || !existsSync(path.join(home, "data", "job-hunt.db"))) throw new CantRemove("There are no jobs to back up.");
  const { backupFolder } = await whatIsKept(root, at);
  const problem = folderProblem(backupFolder, home);
  if (problem) throw new CantRemove(problem);
  const release = hold(home);
  try {
    const db = openDb(path.join(home, "data", "job-hunt.db"));
    try {
      return (await makeBackup(db, backupFolder, at, { last: true })).path;
    } catch (err) {
      throw new CantRemove(`It couldn't be written in ${backupFolder} (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}).`);
    } finally {
      db.$client.close();
    }
  } finally {
    release();
  }
}

function hold(home: string) {
  try {
    return holdData(home);
  } catch (err) {
    throw err instanceof AlreadyOpen ? new CantRemove(err.message) : err;
  }
}

export interface Removed {
  /** The folder for the Recycle Bin, or null when only keys were erased. */
  folder: string | null;
  deleted: string;
  /** The same for when the Recycle Bin doesn't take the folder. */
  deletedWithoutBin: string;
  kept: string;
}

const WORDS: Record<Part, string> = { jobs: "your jobs and drafts", cv: "your CV and profile", signIns: "your sign-ins", keys: "the saved keys" };

/**
 * Moves the chosen parts of every data folder into one new folder, and erases saved keys. The jobs' database takes its
 * keys with it, so "jobs" always erases them. When something can't be moved, what was moved goes back first.
 */
export function takeOut(root: string, chosen: Part[], at = new Date()): Removed {
  const homes = homesIn(root);
  const main = path.join(root, "workspace");
  const parts = new Set<Part>(chosen);
  if (parts.has("jobs")) parts.add("keys");
  const hadKeys = homes.some((h) => itemsOf(path.join(root, h), "keys").length > 0 || databasesOf(path.join(root, h)).some((f) => read(f, holdsKeys)));
  const before = PARTS.filter((p) => (p === "keys" ? hadKeys : homes.some((h) => itemsOf(path.join(root, h), p).length > 0)));

  const folder = path.join(root, `Deleted from Job Hunt ${stamp(at)}`);
  const moves: [from: string, to: string][] = [];
  const undo = () => {
    for (const [from, to] of moves.reverse()) renameSync(to, from);
    for (const f of emptied(folder)) rmdirSync(f);
  };
  const move = (from: string, to: string) => {
    mkdirSync(path.dirname(to), { recursive: true });
    renameSync(from, to);
    moves.push([from, to]);
  };
  const place = (home: string) => (home === "workspace" ? folder : path.join(folder, home));

  const release = homes.includes("workspace") ? hold(main) : () => undefined;
  let done = false;
  try {
    mkdirSync(folder); // new, or this stops
    try {
      for (const h of homes) for (const p of parts) if (p !== "keys") for (const item of itemsOf(path.join(root, h), p)) move(path.join(root, h, item), path.join(place(h), item));
    } catch (err) {
      undo();
      const code = (err as NodeJS.ErrnoException).code ?? "";
      throw /^(EBUSY|EPERM|EACCES)$/.test(code) ? new CantRemove(`Another program is using ${path.basename((err as NodeJS.ErrnoException).path ?? "a file")}. Close Job Hunt and the browser that fills forms.`) : err;
    }
    if (parts.has("keys")) {
      try {
        // Where each database is now: moved, or still in its place.
        for (const h of homes) for (const base of [path.join(root, h), place(h)]) for (const f of databasesOf(base)) eraseKeys(f);
        for (const h of homes) for (const item of itemsOf(path.join(root, h), "keys")) rmSync(path.join(root, h, item));
      } catch (err) {
        undo();
        throw new CantRemove(`The saved keys couldn't all be erased: ${(err as Error).message}. Everything else is where it was.`);
      }
    }
    if (parts.has("cv") && !parts.has("jobs")) for (const h of homes) takeImports(path.join(root, h), place(h));
    done = true;
  } finally {
    release();
    if (!done && existsSync(folder)) for (const f of emptied(folder)) rmdirSync(f);
  }

  // Nothing of yours is left: the caches and the window's memory can go too, as far as they let themselves be moved.
  const left = homes.some((h) => PARTS.some((p) => itemsOf(path.join(root, h), p).length > 0));
  if (!left) {
    const rest = [...homes.flatMap((h) => names(path.join(root, h, "data")).filter((n) => LEFTOVERS.has(n)).map((n) => [path.join(root, h, "data", n), path.join(place(h), "data", n)])), ...names(root).filter((n) => WINDOW.has(n)).map((n) => [path.join(root, n), path.join(folder, "window", n)])];
    for (const [from, to] of rest) {
      try {
        if (!isLink(from)) move(from, to);
      } catch {
        // It stays, and does no harm.
      }
    }
    for (const h of homes) for (const f of emptied(path.join(root, h))) rmdirSync(f);
  }
  for (const f of emptied(folder)) rmdirSync(f);

  const gone = before.filter((p) => parts.has(p) && p !== "keys").map((p) => WORDS[p]);
  const erased = hadKeys && parts.has("keys") ? ["the saved keys (erased)"] : [];
  return {
    folder: existsSync(folder) ? folder : null,
    deleted: listing(["the program", ...gone.map((w, i) => (i === gone.length - 1 ? `${w} (in the Recycle Bin)` : w)), ...erased]),
    deletedWithoutBin: listing(["the program", ...erased]),
    kept: listing(before.filter((p) => !parts.has(p)).map((p) => WORDS[p])),
  };
}

/** The folders under this one, itself included, that hold no file, deepest first: safe to remove one by one. */
function emptied(folder: string): string[] {
  const found: string[] = [];
  const walk = (at: string): boolean => {
    const all = names(at).map((n) => path.join(at, n));
    // Every one is looked at, even after a file was found.
    const empty = all.map((f) => (plainFolder(f) ? walk(f) : false)).every(Boolean);
    if (empty) found.push(at);
    return empty;
  };
  if (plainFolder(folder)) walk(folder);
  return found;
}

/** The text of resumes you imported is in the jobs' database: it goes with your CV, as a file. */
function takeImports(home: string, to: string) {
  const file = path.join(home, "data", "job-hunt.db");
  if (!existsSync(file) || isLink(file)) return;
  read(file, (db) => {
    if (!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'profile_imports'").get()) return;
    const rows = db.prepare("select * from profile_imports").all();
    if (!rows.length) return;
    mkdirSync(path.join(to, "private"), { recursive: true });
    writeFileSync(path.join(to, "private", "imported resumes.json"), JSON.stringify(rows, null, 2));
    db.pragma("secure_delete = ON");
    db.exec("delete from profile_imports");
    db.pragma("wal_checkpoint(TRUNCATE)");
  });
}

/** Where a folder is, said shortly: Documents\Job Hunt App Backup Data. */
export const shortly = (folder: string) => (folder === defaultBackupFolder() ? path.join("Documents", BACKUP_FOLDER) : folder);
