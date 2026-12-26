/**
 * Backups of your data, as often and where Settings, Your data says: the database, your profile and CV (private/) and
 * the drafts' files. Each is a folder laid out like the data folder itself, so it can be brought back as it is. The
 * newest KEEP stay. An old one is removed file by file, from the list it carries, so nothing else is ever deleted.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, rename, rm, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AppDb } from "@/db/client";
import { DRAFTS_DIR } from "@/draft/folder";
import { homeDir } from "@/lib/home";
import { privateDir } from "@/profile/load";
import { copyDatabase, copyFiles, filesIn } from "./copy";
import { eraseKeys, GOOGLE_FILE } from "./keys";

export const KEEP = 7;
export const BACKUP_FOLDER = "Job Hunt App Backup Data";
const LIST = "job-hunt-backup.json";
const NAME = /^Job Hunt \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d$/;
const UNFINISHED = " (unfinished)";

const two = (n: number) => String(n).padStart(2, "0");
/** This moment on your clock, as part of a file name. */
export const stamp = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
const nameFor = (d: Date) => `Job Hunt ${stamp(d)}`;

let documents: string | null = null;

/** Your Documents folder: on Windows it can have been moved, and the registry says where. */
function documentsDir(): string {
  if (documents) return documents;
  let dir = path.join(os.homedir(), "Documents");
  if (process.platform === "win32") {
    try {
      const out = execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders", "/v", "Personal"], { encoding: "utf8", timeout: 3000, windowsHide: true });
      const said = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out)?.[1].replace(/%([^%]+)%/g, (all, name: string) => process.env[name] ?? all);
      if (said && path.isAbsolute(said)) dir = said;
    } catch {
      // The usual place, then.
    }
  }
  return (documents = dir);
}

export const defaultBackupFolder = () => path.join(documentsDir(), BACKUP_FOLDER);

const within = (inner: string, outer: string) => {
  const way = path.relative(path.resolve(outer), path.resolve(inner));
  return !way || (!way.startsWith("..") && !path.isAbsolute(way));
};

/** What's wrong with a folder for backups, or null. */
export function folderProblem(folder: string, home = homeDir(), program = process.cwd()): string | null {
  if (!path.isAbsolute(folder)) return `Give the whole path, such as ${defaultBackupFolder()}.`;
  if (within(folder, home) || within(folder, program)) return "Pick a folder outside the app's own: a backup inside it would be lost with it.";
  if (!existsSync(path.parse(folder).root)) return `${path.parse(folder).root} isn't there. If it's a removable disk, plug it in.`;
  return null;
}

/** Whether both are on the same disk, as far as their paths tell (only Windows' do). */
export const sameDisk = (a: string, b: string) => process.platform === "win32" && path.parse(path.resolve(a)).root.toLowerCase() === path.parse(path.resolve(b)).root.toLowerCase();

/** Removes a backup by its own list. A file of yours inside it stays, and so does its folder. */
async function removeBackup(folder: string): Promise<void> {
  const { files } = JSON.parse(readFileSync(path.join(folder, LIST), "utf8")) as { files: string[] };
  const folders = new Set<string>();
  for (const f of files) {
    const at = path.resolve(folder, f);
    if (!within(at, folder) || at === path.resolve(folder)) continue;
    await unlink(at).catch(() => undefined);
    for (let d = path.dirname(at); d !== path.resolve(folder); d = path.dirname(d)) folders.add(d);
  }
  await unlink(path.join(folder, LIST));
  // rmdir only takes an empty folder; the longest paths are the deepest.
  for (const d of [...folders].sort((a, b) => b.length - a.length)) await rmdir(d).catch(() => undefined);
  await rmdir(folder).catch(() => undefined);
}

/** The backups in a folder, newest first. */
export async function listBackups(folder: string): Promise<string[]> {
  if (!existsSync(folder)) return [];
  const names = (await readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory() && NAME.test(e.name) && existsSync(path.join(folder, e.name, LIST)));
  return names.map((e) => e.name).sort().reverse();
}

/**
 * Makes a backup in this folder now, then removes the ones past the newest KEEP. The uninstaller's `last` one leaves
 * your saved keys and passwords out, and removes no other.
 */
export async function makeBackup(db: AppDb, folder: string, at = new Date(), { last = false } = {}): Promise<{ path: string; bytes: number }> {
  const problem = folderProblem(folder);
  if (problem) throw new Error(problem);
  await mkdir(folder, { recursive: true });
  // What an interrupted backup left.
  for (const e of await readdir(folder)) if (e.endsWith(UNFINISHED) && NAME.test(e.slice(0, -UNFINISHED.length)) && existsSync(path.join(folder, e, LIST))) await removeBackup(path.join(folder, e));

  const done = path.join(folder, nameFor(at));
  const making = done + UNFINISHED;
  if (existsSync(done)) throw new Error("There's a backup from this very second.");
  await mkdir(making); // new, or this stops: what is removed below is only ever this backup's own
  try {
    const parts = [
      { from: privateDir(), to: "private", files: await filesIn(privateDir(), last ? new Set([GOOGLE_FILE]) : undefined) },
      { from: DRAFTS_DIR(), to: path.join("data", "drafts"), files: await filesIn(DRAFTS_DIR()) },
    ];
    const database = path.join("data", "job-hunt.db");
    const files = [database, ...parts.flatMap((p) => p.files.map((f) => path.join(p.to, f)))];
    await writeFile(path.join(making, LIST), JSON.stringify({ app: "Job Hunt", at: at.toISOString(), files }, null, 1));
    await copyDatabase(db.$client, path.join(making, database));
    if (last) eraseKeys(path.join(making, database));
    let { size: bytes } = await stat(path.join(making, database));
    for (const p of parts) bytes += await copyFiles(p.from, path.join(making, p.to), p.files);
    await rename(making, done);
    if (!last) for (const old of (await listBackups(folder)).slice(KEEP)) await removeBackup(path.join(folder, old));
    return { path: done, bytes };
  } catch (err) {
    await rm(making, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}
