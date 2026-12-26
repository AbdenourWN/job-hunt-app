/** Whether a database is older or newer than this version of the app, by the last change made to its tables. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

export const MIGRATIONS = () => path.join(/* turbopackIgnore: true */ process.cwd(), "drizzle");

export function dbAge(db: Database.Database): "empty" | "older" | "same" | "newer" {
  if (!db.prepare("select 1 from sqlite_master where name = '__drizzle_migrations'").get()) return "empty";
  const has = Number(db.prepare("select max(created_at) from __drizzle_migrations").pluck().get() ?? 0);
  if (!has) return "empty";
  const { entries } = JSON.parse(readFileSync(path.join(MIGRATIONS(), "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
  const newest = Math.max(...entries.map((e) => e.when));
  return has > newest ? "newer" : has < newest ? "older" : "same";
}
