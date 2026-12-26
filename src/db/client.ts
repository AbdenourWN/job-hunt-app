import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { homePath } from "@/lib/home";
import { dbAge, MIGRATIONS } from "./age";
import * as schema from "./schema";

/** The database file both programs share. JOB_HUNT_DB can point elsewhere. */
export const dbFile = () => process.env.JOB_HUNT_DB ?? homePath("data", "job-hunt.db");

/**
 * Opens something on the disk, trying again for `ms` while the system says no. On Windows a virus scanner can hold one
 * of SQLite's files for a moment, and SQLite then stops with "disk I/O error" though nothing is wrong.
 */
export function patiently<T>(open: () => T, ms = 10_000): T {
  for (const until = Date.now() + ms; ; ) {
    try {
      return open();
    } catch (err) {
      if (!/^SQLITE_(IOERR|CANTOPEN)/.test((err as { code?: string }).code ?? "") || Date.now() >= until) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

function connect(file: string) {
  const sqlite = new Database(file);
  try {
    // One program can read while the other writes.
    sqlite.pragma("journal_mode = WAL");
    return sqlite;
  } catch (err) {
    sqlite.close();
    throw err;
  }
}

/** Opens a connection. Tests pass ":memory:" for a throwaway database. */
export function openDb(file = dbFile()) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = patiently(() => connect(file));
  // A write that meets the other program's write waits up to 5 s instead of failing.
  sqlite.pragma("busy_timeout = 5000");
  // A row can't point to a row that doesn't exist.
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

export type AppDb = ReturnType<typeof openDb>;

/** The data was used by a newer version, whose tables this one doesn't know. */
export class NewerData extends Error {
  constructor() {
    super("Your data was last used by a newer version of Job Hunt. Update this one, then open it again. Nothing was changed.");
    this.name = "NewerData";
  }
}

/**
 * Applies the SQL files in drizzle/ this database doesn't have yet. Existing data stays. Foreign keys are off
 * meanwhile: a migration that rebuilds a table drops the old one, and with them on that drop would delete every
 * row pointing to it. (The PRAGMA inside a migration can't do it: migrations run in a transaction, where it's
 * ignored.) Afterwards every reference is checked, and a broken one stops everything.
 */
export function applyMigrations(db: AppDb) {
  if (dbAge(db.$client) === "newer") throw new NewerData();
  db.$client.pragma("foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder: MIGRATIONS() });
  } finally {
    db.$client.pragma("foreign_keys = ON");
  }
  const broken = db.$client.pragma("foreign_key_check") as unknown[];
  if (broken.length) throw new Error(`The migration left ${broken.length} broken references: restore the copy in data/before-update.`);
}

// Kept on globalThis because Next.js reloads modules while code changes: one connection per program.
const cache = globalThis as { jobHuntDb?: AppDb };

/** The connection each program uses. */
export function getDb(): AppDb {
  cache.jobHuntDb ??= openDb();
  return cache.jobHuntDb;
}
