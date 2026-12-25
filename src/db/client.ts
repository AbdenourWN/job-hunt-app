import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

/** The database file both programs share. JOB_HUNT_DB can point elsewhere. */
export const DB_FILE = process.env.JOB_HUNT_DB ?? path.join(process.cwd(), "data", "job-hunt.db");

/** Opens a connection. Tests pass ":memory:" for a throwaway database. */
export function openDb(file = DB_FILE) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  // One program can read while the other writes.
  sqlite.pragma("journal_mode = WAL");
  // A write that meets the other program's write waits up to 5 s instead of failing.
  sqlite.pragma("busy_timeout = 5000");
  // A row can't point to a row that doesn't exist.
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

export type AppDb = ReturnType<typeof openDb>;

/**
 * Applies the SQL files in drizzle/ this database doesn't have yet. Existing data stays. Foreign keys are off
 * meanwhile: a migration that rebuilds a table drops the old one, and with them on that drop would delete every
 * row pointing to it. (The PRAGMA inside a migration can't do it: migrations run in a transaction, where it's
 * ignored.) Afterwards every reference is checked, and a broken one stops everything.
 */
export function applyMigrations(db: AppDb) {
  db.$client.pragma("foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  } finally {
    db.$client.pragma("foreign_keys = ON");
  }
  const broken = db.$client.pragma("foreign_key_check") as unknown[];
  if (broken.length) throw new Error(`The migration left ${broken.length} broken references: restore the backup in data/.`);
}

// Kept on globalThis because Next.js reloads modules while code changes: one connection per program.
const cache = globalThis as { jobHuntDb?: AppDb };

/** The connection each program uses. */
export function getDb(): AppDb {
  cache.jobHuntDb ??= openDb();
  return cache.jobHuntDb;
}
