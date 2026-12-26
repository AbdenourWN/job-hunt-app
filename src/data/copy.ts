/** Copies that are checked: of the database while it is in use, and of folders. */
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";

/** Copies an open database to a new file, whole and as of one moment, and checks the copy. */
export async function copyDatabase(from: Database.Database, to: string): Promise<void> {
  if (existsSync(to)) throw new Error(`${to} is there already.`);
  await mkdir(path.dirname(to), { recursive: true });
  await from.backup(to);
  const copy = new Database(to);
  try {
    // One file, without the two that go with a database in use.
    copy.pragma("journal_mode = DELETE");
    if (copy.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("The copy of the database is damaged.");
  } finally {
    copy.close();
  }
}

/** The files under a folder, by their path inside it, without the folders and files named in `skip`. Links are left out. */
export async function filesIn(folder: string, skip: ReadonlySet<string> = new Set()): Promise<string[]> {
  const found: string[] = [];
  async function walk(inside: string) {
    for (const e of await readdir(path.join(folder, inside), { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const at = path.join(inside, e.name);
      if (e.isDirectory()) await walk(at);
      else if (e.isFile()) found.push(at);
    }
  }
  if (existsSync(folder)) await walk("");
  return found;
}

function fingerprint(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file).on("error", reject).on("data", (d) => hash.update(d)).on("end", () => resolve(hash.digest("hex")));
  });
}

/** Copies these files from one folder to another and compares each copy with its original. Returns their size together. */
export async function copyFiles(from: string, to: string, files: string[]): Promise<number> {
  let bytes = 0;
  for (const f of files) {
    const [source, target] = [path.join(from, f), path.join(to, f)];
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
    const [a, b] = await Promise.all([fingerprint(source), fingerprint(target)]);
    if (a !== b) throw new Error(`${source} changed while it was copied: close what uses it and try again.`);
    bytes += (await stat(target)).size;
  }
  return bytes;
}
