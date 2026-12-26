/** The keys and passwords the app keeps, and erasing them: your AI keys, your email's app password and the Gmail connection. */
import { existsSync } from "node:fs";
import Database from "better-sqlite3";
import { patiently } from "@/db/client";

/** Its file in private/: the Google sign-in's own ID and secret. */
export const GOOGLE_FILE = "google-oauth.json";

const hasTable = (db: Database.Database, name: string) => !!db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(name);

/** The setting with the added AIs, when at least one has a key. */
function withKeys(db: Database.Database): Record<string, unknown>[] | null {
  const said = db.prepare("select value from settings where key = 'aiProviders'").pluck().get() as string | undefined;
  const list: unknown = said ? JSON.parse(said) : null;
  return Array.isArray(list) && list.some((p) => p?.apiKey) ? list : null;
}

/** Whether this database holds any. */
export function holdsKeys(db: Database.Database): boolean {
  if (!hasTable(db, "settings")) return false;
  return withKeys(db) !== null || !!db.prepare("select 1 from settings where key in ('gmail', 'mailSender') and value <> 'null'").get();
}

/** Erases them from a database file, from its unused space too: a deleted row would still be readable in it. */
export function eraseKeys(file: string) {
  if (!existsSync(file)) return;
  patiently(() => {
    const db = new Database(file, { fileMustExist: true, timeout: 5000 });
    try {
      if (!hasTable(db, "settings")) return;
      db.pragma("secure_delete = ON");
      db.transaction(() => {
        const list = withKeys(db);
        if (list) db.prepare("update settings set value = ? where key = 'aiProviders'").run(JSON.stringify(list.map((p) => ({ ...p, apiKey: null }))));
        db.prepare("delete from settings where key in ('gmail', 'mailSender')").run();
      })();
      db.exec("VACUUM");
      // The write-ahead file has the old pages until it is emptied.
      db.pragma("wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
  });
}
