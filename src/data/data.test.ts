import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbAge } from "@/db/age";
import { applyMigrations, NewerData, openDb, type AppDb } from "@/db/client";
import { jobs } from "@/db/schema";
import { saveFound } from "@/db/jobs";
import { finishRun, takeNextRun } from "@/db/runs";
import { setSetting } from "@/db/settings";
import { MOVED_NOTE, movedTo } from "@/lib/home";
import { saveSetup } from "@/setup/state";
import { freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { queueBackup } from "@/worker/schedule";
import { defaultBackupFolder, folderProblem, KEEP, listBackups, makeBackup } from "./backup";
import { copyBeforeUpdate } from "./before-update";
import { bringIn, countJobs, look } from "./bring-in";
import { AlreadyOpen, holdData, letGoOfAll, openedBy } from "./lock";

let dir: string;
const open: AppDb[] = [];
const put = (file: string, text: string) => (mkdirSync(path.dirname(file), { recursive: true }), writeFileSync(file, text));

/** A data folder like the browser version's: one job, a CV, a draft's file and an apply browser with a cache. */
function dataFolder(name: string, project = true): string {
  const home = path.join(dir, name);
  const db = openDb(path.join(home, "data", "job-hunt.db"));
  applyMigrations(db);
  saveFound(db, toFoundJob(freehireJob()), null);
  db.$client.close();
  put(path.join(home, "private", "cv.json"), "{}");
  put(path.join(home, "private", "history", "old.json"), "old");
  put(path.join(home, "data", "drafts", "1-acme", "Test Person - CV.pdf"), "%PDF");
  put(path.join(home, "data", "apply-browser", "Default", "Cookies"), "signed in");
  put(path.join(home, "data", "apply-browser", "Default", "Cache", "big"), "cache");
  if (project) put(path.join(home, "package.json"), '{"name":"job-hunt-app"}');
  return home;
}

/** Every file under a folder with its fingerprint, without the files SQLite and the lock keep beside a database. */
const everything = (folder: string) =>
  Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !/^(open\.(lock|json)|job-hunt\.db-(wal|shm))$/.test(e.name))
      .map((e) => path.join(e.parentPath, e.name))
      .map((f) => [path.relative(folder, f), createHash("sha256").update(readFileSync(f)).digest("hex")]),
  );

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-data-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const db of open.splice(0)) db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("one version open at a time", () => {
  it("refuses a second program, says which one is open, and lets go at the end", () => {
    vi.stubEnv("JOB_HUNT_DESKTOP", "1");
    const release = holdData(dir, 0);
    expect(() => holdData(dir, 0)).toThrow(AlreadyOpen);
    expect(() => holdData(dir, 0)).toThrow("open as the desktop program");
    expect(openedBy(dir)).toBe("as the desktop program");
    release();
    expect(openedBy(dir)).toBeNull();
    holdData(dir, 0)();
  });

  it("stays held through a memory clean-up, even when nobody keeps what lets go of it", async () => {
    setFlagsFromString("--expose-gc");
    const cleanUp = runInNewContext("gc") as () => void;
    (() => void holdData(dir, 0))();
    await new Promise((r) => setTimeout(r, 20));
    cleanUp();
    await new Promise((r) => setTimeout(r, 50));
    const still = openedBy(dir);
    letGoOfAll();
    expect(still).toBe("in the browser version");
  });

  it("is let go when the program is killed", async () => {
    mkdirSync(path.join(dir, "data"));
    const other = spawn(process.execPath, ["-e", `const D=require("better-sqlite3");const d=new D(process.argv[1]);d.exec("BEGIN EXCLUSIVE");console.log("held");setInterval(()=>{},1000)`, path.join(dir, "data", "open.lock")], { cwd: process.cwd() });
    await new Promise((r) => other.stdout.once("data", r));
    expect(openedBy(dir)).toBe("somewhere else");
    other.kill("SIGKILL");
    await new Promise((r) => other.once("exit", r));
    expect(openedBy(dir)).toBeNull();
  });

  it("changes nothing in a folder that has no lock", () => {
    expect(openedBy(dir)).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("a newer or older version's data", () => {
  it("is refused when newer, and copied before an update", async () => {
    const db = openDb(path.join(dir, "data", "job-hunt.db"));
    open.push(db);
    expect(dbAge(db.$client)).toBe("empty");
    applyMigrations(db);
    expect(dbAge(db.$client)).toBe("same");
    expect(await copyBeforeUpdate(db.$client, path.join(dir, "data"))).toBeNull();

    const last = db.$client.prepare("select max(created_at) from __drizzle_migrations").pluck().get() as number;
    db.$client.prepare("update __drizzle_migrations set created_at = ? where created_at = ?").run(last + 1, last);
    expect(() => applyMigrations(db)).toThrow(NewerData);
    db.$client.prepare("delete from __drizzle_migrations where created_at = ?").run(last + 1);
    expect(dbAge(db.$client)).toBe("older");
    for (let i = 0; i < 5; i++) await copyBeforeUpdate(db.$client, path.join(dir, "data"), new Date(Date.UTC(2026, 0, 1 + i)));
    expect(readdirSync(path.join(dir, "data", "before-update"))).toEqual(["job-hunt 2026-01-03 00.00.00.db", "job-hunt 2026-01-04 00.00.00.db", "job-hunt 2026-01-05 00.00.00.db"]);
  });
});

describe("backups", () => {
  const at = (day: number) => new Date(2026, 2, day, 9, 30, 5);
  let home: string;
  let db: AppDb;
  let folder: string;
  beforeEach(() => {
    home = dataFolder("home");
    vi.stubEnv("JOB_HUNT_HOME", home);
    db = openDb(path.join(home, "data", "job-hunt.db"));
    open.push(db);
    folder = path.join(dir, "Job Hunt App Backup Data");
  });

  it("copies the database in use, the CV and the drafts, without the browser", async () => {
    saveFound(db, toFoundJob({ ...freehireJob(), public_slug: "second", id: 2 } as never), null);
    const made = await makeBackup(db, folder, at(1));
    expect(made.path).toBe(path.join(folder, "Job Hunt 2026-03-01 09.30.05"));
    expect(Object.keys(everything(made.path)).sort()).toEqual([path.join("data", "drafts", "1-acme", "Test Person - CV.pdf"), path.join("data", "job-hunt.db"), "job-hunt-backup.json", path.join("private", "cv.json"), path.join("private", "history", "old.json")].sort());
    expect(countJobs(made.path)).toBe(db.select().from(jobs).all().length);
    // Laid out like a data folder, so it can be brought back.
    expect(look(made.path, path.join(dir, "new"))).toMatchObject({ hasCv: true, project: false });
  });

  it(`keeps the newest ${KEEP}, and never deletes a file it didn't make`, async () => {
    put(path.join(folder, "mine.txt"), "mine");
    put(path.join(folder, "Job Hunt 2020-01-01 00.00.00", "mine.txt"), "looks like a backup, isn't one");
    await makeBackup(db, folder, at(1));
    await makeBackup(db, folder, at(2));
    put(path.join(folder, "Job Hunt 2026-03-01 09.30.05", "private", "my note.txt"), "mine");
    for (let d = 3; d <= KEEP + 2; d++) await makeBackup(db, folder, at(d));
    expect(await listBackups(folder)).toHaveLength(KEEP);
    expect(existsSync(path.join(folder, "Job Hunt 2026-03-02 09.30.05"))).toBe(false);
    expect(Object.keys(everything(path.join(folder, "Job Hunt 2026-03-01 09.30.05")))).toEqual([path.join("private", "my note.txt")]);
    expect(readFileSync(path.join(folder, "mine.txt"), "utf8")).toBe("mine");
    expect(existsSync(path.join(folder, "Job Hunt 2020-01-01 00.00.00", "mine.txt"))).toBe(true);
  });

  it("a list that points outside its backup deletes nothing there", async () => {
    put(path.join(dir, "precious.txt"), "mine");
    put(path.join(folder, "Job Hunt 2020-01-01 00.00.00", "job-hunt-backup.json"), JSON.stringify({ files: ["../../precious.txt", path.join(dir, "precious.txt"), ".."] }));
    for (let d = 1; d <= KEEP; d++) await makeBackup(db, folder, at(d));
    expect(await listBackups(folder)).toHaveLength(KEEP);
    expect(readFileSync(path.join(dir, "precious.txt"), "utf8")).toBe("mine");
  });

  it("leaves nothing half done, and refuses folders that make no sense", async () => {
    vi.stubEnv("JOB_HUNT_PRIVATE", path.join(home, "package.json")); // not a folder: the backup fails
    await expect(makeBackup(db, folder, at(1))).rejects.toThrow();
    expect(readdirSync(folder)).toEqual([]);
    expect(folderProblem("backups")).toContain("whole path");
    expect(folderProblem(path.join(home, "data", "backups"))).toContain("outside the app's own");
    expect(folderProblem(folder)).toBeNull();
    expect(path.basename(defaultBackupFolder())).toBe("Job Hunt App Backup Data");
  });

  it("runs once setup is finished, as often as asked, at once for a new folder, and an hour after a failure", () => {
    const end = (status: "done" | "failed", when: Date) => {
      const run = takeNextRun(db)!;
      finishRun(db, run.id, status, "x");
      db.$client.prepare("update runs set finished_at = ? where id = ?").run(when.toISOString(), run.id);
    };
    const done = (when: Date) => setSetting(db, "lastBackup", { at: when.toISOString(), folder: defaultBackupFolder(), path: "", bytes: 1 });
    expect(queueBackup(db, at(1))).toBeNull();
    saveSetup(db, (s) => ({ ...s, finishedAt: at(1).toISOString() }));
    expect(queueBackup(db, at(1))).not.toBeNull();
    expect(queueBackup(db, at(1))).toBeNull(); // one is waiting
    end("failed", at(1));
    expect(queueBackup(db, new Date(at(1).getTime() + 30 * 60_000))).toBeNull();
    expect(queueBackup(db, new Date(at(1).getTime() + 61 * 60_000))).not.toBeNull();
    end("done", at(1));
    done(at(1));
    const days = (every: "day" | "week" | "2weeks" | "month" | "off", d: number) => {
      setSetting(db, "backup", { every, folder: null });
      const id = queueBackup(db, new Date(2026, 2, 1 + d, 0, 5));
      if (id) end("done", at(1));
      return id !== null;
    };
    expect([days("day", 0), days("day", 1), days("week", 6), days("week", 7), days("2weeks", 13), days("2weeks", 14), days("month", 29), days("month", 30), days("off", 400)]).toEqual([false, true, false, true, false, true, false, true, false]);
    setSetting(db, "backup", { every: "month", folder });
    expect(queueBackup(db, at(1))).not.toBeNull();
  });
});

describe("bringing data into the desktop version", () => {
  it("copies and checks everything, leaves the original as it was, and points the browser version at the copy", async () => {
    const project = dataFolder("project");
    const before = everything(project);
    const home = path.join(dir, "app data", "workspace");
    const { found, aside } = await bringIn(project, home);
    expect(found).toMatchObject({ jobs: 1, drafts: 0, hasCv: true, project: true });
    expect(aside).toBeNull();
    const { [MOVED_NOTE]: note, ...after } = everything(project);
    expect(note).toBeTruthy();
    expect(after).toEqual(before);
    expect(movedTo(project)).toBe(home);
    expect(countJobs(home)).toBe(1);
    const copy = everything(home);
    for (const f of ["private/cv.json", "private/history/old.json", "data/drafts/1-acme/Test Person - CV.pdf", "data/apply-browser/Default/Cookies"]) expect(copy[path.normalize(f)]).toBe(before[path.normalize(f)]);
    expect(copy[path.normalize("data/apply-browser/Default/Cache/big")]).toBeUndefined();
    expect(readdirSync(path.dirname(home))).toEqual(["workspace"]);
    // A second time would put the older copy over the newer data.
    expect(() => look(project, home)).toThrow("older copy");
  });

  it("sets aside what the desktop version had, whole", async () => {
    const home = dataFolder("workspace", false);
    const had = everything(home);
    put(path.join(home, "private", "cv.json"), '{"name":"desktop"}');
    const { aside } = await bringIn(path.join(dataFolder("project"), "data"), home);
    expect(everything(aside!)).toEqual({ ...had, [path.join("private", "cv.json")]: createHash("sha256").update('{"name":"desktop"}').digest("hex") });
    expect(readFileSync(path.join(home, "private", "cv.json"), "utf8")).toBe("{}");
  });

  it("refuses, changing nothing, what isn't Job Hunt's, is open, is newer, or is itself", async () => {
    const home = dataFolder("workspace", false);
    const project = dataFolder("project");
    const before = everything(home);
    await expect(bringIn(path.join(dir, "nowhere"), home)).rejects.toThrow("no Job Hunt data");
    await expect(bringIn(home, home)).rejects.toThrow("already");
    const release = holdData(project, 0);
    await expect(bringIn(project, home)).rejects.toThrow("Close it first");
    release();
    const db = new Database(path.join(project, "data", "job-hunt.db"));
    db.exec("update __drizzle_migrations set created_at = created_at + 1e12");
    db.close();
    await expect(bringIn(project, home)).rejects.toThrow("newer version");
    expect(everything(home)).toEqual(before);
    expect(existsSync(path.join(project, MOVED_NOTE))).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(["project", "workspace"]);
  });
});

it("a note that points at data that is gone stops the app instead of showing an old copy", async () => {
  put(path.join(dir, MOVED_NOTE), JSON.stringify({ home: path.join(dir, "gone") }));
  vi.resetModules();
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.stubEnv("JOB_HUNT_HOME", "");
  const { homeDir } = await import("@/lib/home");
  expect(() => homeDir()).toThrow("isn't there now");
  cwd.mockRestore();
});

