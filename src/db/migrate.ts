/**
 * Brings the database up to date. npm run dev, start.sh and the desktop program run this first, alone, so two programs
 * never change the tables at the same time. It stops, changing nothing, when the other version is open or the data is
 * from a newer one, and copies the database before it changes it.
 */
import path from "node:path";
import { copyBeforeUpdate } from "@/data/before-update";
import { AlreadyOpen, holdData } from "@/data/lock";
import { lastWords } from "@/lib/last-words";
import { applyMigrations, dbFile, NewerData, openDb } from "./client";

async function main() {
  const file = dbFile();
  const release = process.env.JOB_HUNT_DB ? () => undefined : holdData();
  const db = openDb(file);
  try {
    const copy = await copyBeforeUpdate(db.$client, path.dirname(file));
    if (copy) console.log(`[db] copied before the update: ${copy}`);
    applyMigrations(db);
  } finally {
    // Closed properly, SQLite leaves none of its helper files for the next program to clear away.
    db.$client.close();
    release();
  }
  return `[db] up to date: ${file}`;
}

main().then(
  // Inside the desktop program nothing else would end it.
  (done) => lastWords(done, 0),
  (err: Error) => lastWords(`[db] stopped: ${err.message}`, err instanceof AlreadyOpen ? 3 : err instanceof NewerData ? 4 : 1),
);
