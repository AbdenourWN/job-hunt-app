/**
 * One version open at a time. The worker keeps data/open.lock to itself for as long as it runs: a small SQLite file
 * held by an open transaction. The system lets go of it when the program ends, even in a crash, so it never stays
 * locked by mistake. data/open.json says which version holds it, for the message.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { homeDir, movedTo } from "@/lib/home";
import { noteSharing } from "./shared";

/** The other version is open. */
export class AlreadyOpen extends Error {
  constructor(readonly by: string) {
    super(`Job Hunt is already open ${by}. Both versions use the same data, so close that one first.`);
    this.name = "AlreadyOpen";
  }
}

function holder(home: string): string {
  try {
    const { by, url } = JSON.parse(readFileSync(path.join(home, "data", "open.json"), "utf8")) as { by?: string; url?: string };
    return by === "desktop" ? "as the desktop program" : `in the browser version${url ? ` (${url})` : ""}`;
  } catch {
    return "somewhere else";
  }
}

// Node closes a database nothing refers to any more, which would let go of the lock while the program still runs.
const held = new Set<Database.Database>();

const isBusy = (err: unknown) => /^SQLITE_(BUSY|LOCKED)/.test((err as { code?: string }).code ?? "");

/**
 * Takes a data folder for this program and returns the function that lets go of it. It waits `waitMs` for a program
 * that is just stopping, then throws AlreadyOpen.
 */
export function holdData(home = homeDir(), waitMs = 4000): () => void {
  mkdirSync(path.join(home, "data"), { recursive: true });
  const lock = new Database(path.join(home, "data", "open.lock"), { timeout: waitMs });
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (err) {
    lock.close();
    throw isBusy(err) ? new AlreadyOpen(holder(home)) : err;
  }
  held.add(lock);
  writeFileSync(path.join(home, "data", "open.json"), JSON.stringify({ by: process.env.JOB_HUNT_DESKTOP === "1" ? "desktop" : "browser", url: process.env.JOB_HUNT_URL }));
  // The browser version with its data here: the desktop program's uninstaller has to know.
  if (process.env.JOB_HUNT_DESKTOP !== "1" && movedTo(process.cwd()) === home) noteSharing(home, process.cwd());
  return () => {
    held.delete(lock);
    lock.close();
  };
}

/** Lets go of every folder this program holds. */
export function letGoOfAll() {
  for (const lock of held) lock.close();
  held.clear();
}

/** Whether a program has this data folder open now, and which. It changes nothing in a folder without a lock. */
export function openedBy(home: string): string | null {
  if (!existsSync(path.join(home, "data", "open.lock"))) return null;
  const lock = new Database(path.join(home, "data", "open.lock"), { timeout: 0 });
  try {
    lock.exec("BEGIN EXCLUSIVE");
    return null;
  } catch (err) {
    if (isBusy(err)) return holder(home);
    throw err;
  } finally {
    lock.close();
  }
}
