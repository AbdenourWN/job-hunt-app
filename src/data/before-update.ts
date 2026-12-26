/** A copy of the database before a new version changes its tables, in data/before-update. The newest 3 stay. */
import { existsSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { dbAge } from "@/db/age";
import { copyDatabase } from "./copy";

const NAME = /^job-hunt \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.db$/;

/** Makes the copy when an update is about to change this database. Returns its path, or null when none was needed. */
export async function copyBeforeUpdate(db: Database.Database, dataDir: string, at = new Date()): Promise<string | null> {
  if (dbAge(db) !== "older") return null;
  const folder = path.join(dataDir, "before-update");
  const file = path.join(folder, `job-hunt ${at.toISOString().slice(0, 19).replace("T", " ").replaceAll(":", ".")}.db`);
  if (!existsSync(file)) await copyDatabase(db, file);
  for (const old of readdirSync(folder).filter((f) => NAME.test(f)).sort().reverse().slice(3)) unlinkSync(path.join(folder, old));
  return file;
}
