import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyMigrations, openDb } from "@/db/client";
import { startImport } from "@/db/imports";
import { saveFound } from "@/db/jobs";
import { getSetting, setSetting } from "@/db/settings";
import { freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { listBackups } from "./backup";
import { bringIn, countJobs } from "./bring-in";
import { holdData, letGoOfAll } from "./lock";
import { CantRemove, lastBackup, takeOut, whatIsKept, type Part } from "./remove";
import { noteSharing, sharedBy } from "./shared";

const SECRETS = ["test-ai-key-111", "test-mail-password-222", "test-gmail-token-333", "test-google-secret-444"];
let dir: string;
let root: string;
const put = (file: string, text: string) => (mkdirSync(path.dirname(file), { recursive: true }), writeFileSync(file, text));
const at = (...parts: string[]) => path.join(root, ...parts);
const files = (folder: string) => (existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => path.relative(folder, path.join(e.parentPath, e.name)).replaceAll("\\", "/")).sort() : []);
const leaks = (folder: string) => files(folder).filter((f) => SECRETS.some((s) => readFileSync(path.join(folder, f)).includes(s)));

/** Invented data with every part, as the desktop program leaves it. */
function fill(name = "workspace") {
  const db = openDb(at(name, "data", "job-hunt.db"));
  applyMigrations(db);
  saveFound(db, toFoundJob(freehireJob()), null);
  setSetting(db, "aiProviders", [{ id: "a", name: "An AI", baseUrl: "https://ai.example", apiKey: SECRETS[0] }]);
  setSetting(db, "mailSender", { provider: "other", host: "smtp.example.com", port: 465, address: "test@example.com", name: "Test Person", password: SECRETS[1] } as never);
  setSetting(db, "gmail", { refreshToken: SECRETS[2], email: "test@example.com", connectedAt: "2026-12-01T00:00:00Z" });
  setSetting(db, "backup", { every: "day", folder: path.join(dir, "backups") });
  startImport(db, "resume.pdf", "Test Person built things at Acme.");
  db.$client.pragma("wal_checkpoint(TRUNCATE)");
  db.$client.close();
  put(at(name, "private", "cv.json"), "{}");
  put(at(name, "private", "history", "old.json"), "old");
  put(at(name, "private", "google-oauth.json"), SECRETS[3]);
  put(at(name, "data", "drafts", "1-acme", "Test Person - CV.pdf"), "%PDF");
  put(at(name, "data", "apply-browser", "Default", "Cookies"), "signed in");
  put(at(name, "data", "latex-cache", "font"), "font");
  put(at(name, "data", "desktop.log"), "log");
}
/** An older copy of the database, which still has the keys. */
function olderCopy(name = "workspace") {
  mkdirSync(at(name, "data", "before-update"));
  const db = new Database(at(name, "data", "job-hunt.db"));
  db.exec(`VACUUM INTO '${at(name, "data", "before-update", "job-hunt 2026-12-01 10.00.00.db").replaceAll("'", "''")}'`);
  db.close();
}

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-remove-"));
  root = path.join(dir, "Job Hunt");
  fill();
  put(at("Cache", "x"), "cache");
  put(at("desktop.json"), "{}");
  put(at("mine.txt"), "mine");
  put(at("workspace", "data", "my notes.txt"), "mine");
});
afterEach(() => {
  letGoOfAll();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("what the uninstaller shows", () => {
  it("counts what is there, and changes nothing", async () => {
    const before = files(root);
    const kept = await whatIsKept(root);
    expect(kept).toMatchObject({ jobs: 1, drafts: 0, has: { jobs: true, cv: true, keys: true, signIns: true }, backupFolder: path.join(dir, "backups"), lastBackup: null, shared: false });
    expect(kept.about.jobs).toMatch(/^1 job and 0 drafts, /);
    expect(kept.about.keys).toContain("not kept in the Recycle Bin");
    expect(files(root)).toEqual(before);
  });

  it("still says what is there when the backup folder can't be read", async () => {
    put(path.join(dir, "backups"), "a file, not a folder");
    expect(await whatIsKept(root)).toMatchObject({ jobs: 1, lastBackup: null });
    await expect(lastBackup(root)).rejects.toThrow(CantRemove);
  });

  it("copes with a program that was never opened", async () => {
    expect((await whatIsKept(path.join(dir, "nothing"))).has).toEqual({ jobs: false, cv: false, keys: false, signIns: false });
    mkdirSync(path.join(dir, "empty", "workspace", "data"), { recursive: true });
    expect(takeOut(path.join(dir, "empty"), ["jobs", "cv", "keys", "signIns"])).toMatchObject({ deleted: "the program", kept: "" });
  });

  it("knows the browser version uses the same data, until its note is gone", async () => {
    const project = path.join(dir, "project");
    put(path.join(project, "data", "moved-to.json"), JSON.stringify({ home: at("workspace") }));
    noteSharing(at("workspace"), project);
    noteSharing(at("workspace"), project);
    expect(sharedBy(at("workspace"))).toEqual([project]);
    expect((await whatIsKept(root)).shared).toBe(true);
    rmSync(path.join(project, "data", "moved-to.json"));
    expect((await whatIsKept(root)).shared).toBe(false);
    put(at("workspace", "data", "open.json"), JSON.stringify({ by: "browser" }));
    expect((await whatIsKept(root)).shared).toBe(true);
  });
});

describe("the last backup", () => {
  it("has everything but the keys, and removes no older backup", async () => {
    vi.stubEnv("JOB_HUNT_HOME", at("workspace"));
    const made = [];
    for (let i = 1; i <= 9; i++) made.push(await lastBackup(root, new Date(2026, 11, i, 12)));
    expect(await listBackups(path.join(dir, "backups"))).toHaveLength(9);
    expect(countJobs(made[8])).toBe(1);
    expect(files(made[8])).toEqual(["data/drafts/1-acme/Test Person - CV.pdf", "data/job-hunt.db", "job-hunt-backup.json", "private/cv.json", "private/history/old.json"]);
    expect(leaks(path.join(dir, "backups"))).toEqual([]);
    // The data itself is as it was.
    expect(leaks(at("workspace"))).toEqual(["data/job-hunt.db", "private/google-oauth.json"]);
    expect((await whatIsKept(root, new Date(2026, 11, 26))).lastBackup).toBe("9 December");
    expect((await whatIsKept(root, new Date(2027, 1, 1))).about.keys).toContain("Backups made earlier still have them");
  });

  it("says why it can't, without touching anything", async () => {
    const db = openDb(at("workspace", "data", "job-hunt.db"));
    setSetting(db, "backup", { every: "day", folder: at("workspace", "backups") });
    db.$client.close();
    vi.stubEnv("JOB_HUNT_HOME", at("workspace"));
    await expect(lastBackup(root)).rejects.toThrow("Pick a folder outside the app's own");
  });
});

describe("deleting", () => {
  const mine = ["mine.txt", "workspace/data/my notes.txt"];
  const has = (parts: Part[]) => whatIsKept(root).then((k) => expect(Object.entries(k.has).filter(([, on]) => on).map(([p]) => p).sort()).toEqual([...parts].sort()));

  it("moves only the jobs, and erases the keys they hold", async () => {
    olderCopy();
    const { folder, deleted, kept } = takeOut(root, ["jobs"]);
    expect(deleted).toBe("the program, your jobs and drafts (in the Recycle Bin) and the saved keys (erased)");
    expect(kept).toBe("your CV and profile and your sign-ins");
    expect(files(folder!)).toEqual(["data/before-update/job-hunt 2026-12-01 10.00.00.db", "data/drafts/1-acme/Test Person - CV.pdf", "data/job-hunt.db"]);
    expect(leaks(root)).toEqual([]);
    await has(["cv", "signIns"]);
    expect(files(root)).toEqual(expect.arrayContaining([...mine, "workspace/private/cv.json", "Cache/x", "desktop.json"]));
    // Taken out of the Recycle Bin, it can be brought in again.
    vi.stubEnv("JOB_HUNT_HIDDEN", "1");
    const back = path.join(dir, "back");
    await bringIn(folder!, back);
    expect(countJobs(back)).toBe(1);
  });

  it("moves only the CV, with the resumes you imported", async () => {
    const { folder } = takeOut(root, ["cv"]);
    expect(files(folder!)).toEqual(["private/cv.json", "private/history/old.json", "private/imported resumes.json"]);
    expect(readFileSync(path.join(folder!, "private", "imported resumes.json"), "utf8")).toContain("built things at Acme");
    expect(readFileSync(at("workspace", "data", "job-hunt.db")).includes("built things at Acme")).toBe(false);
    await has(["jobs", "keys", "signIns"]);
  });

  it("erases only the keys, everywhere, and keeps the rest working", async () => {
    olderCopy();
    expect(leaks(root)).toHaveLength(3);
    expect(takeOut(root, ["keys"])).toEqual({ folder: null, deleted: "the program and the saved keys (erased)", deletedWithoutBin: "the program and the saved keys (erased)", kept: "your jobs and drafts, your CV and profile and your sign-ins" });
    expect(leaks(root)).toEqual([]);
    await has(["jobs", "cv", "signIns"]);
    const db = openDb(at("workspace", "data", "job-hunt.db"));
    expect(getSetting(db, "aiProviders")).toMatchObject([{ name: "An AI", apiKey: null }]);
    expect([getSetting(db, "gmail"), getSetting(db, "mailSender")]).toEqual([null, null]);
    db.$client.close();
  });

  it("moves only the sign-ins", async () => {
    expect(files(takeOut(root, ["signIns"]).folder!)).toEqual(["data/apply-browser/Default/Cookies"]);
    await has(["jobs", "cv", "keys"]);
  });

  it("with everything chosen, takes the caches and older copies too, and leaves what isn't the app's", async () => {
    fill("workspace before 2026-12-20 10.00.00");
    put(at("workspace of mine", "data", "drafts", "x"), "mine");
    const { folder, kept } = takeOut(root, ["jobs", "cv", "keys", "signIns"]);
    expect(kept).toBe("");
    expect(files(root).filter((f) => !f.startsWith(path.basename(folder!)))).toEqual(["mine.txt", "workspace of mine/data/drafts/x", "workspace/data/my notes.txt"]);
    expect(files(folder!)).toEqual(expect.arrayContaining(["window/Cache/x", "window/desktop.json", "data/latex-cache/font", "workspace before 2026-12-20 10.00.00/private/cv.json"]));
    expect(existsSync(at("workspace before 2026-12-20 10.00.00"))).toBe(false);
    expect(leaks(root)).toEqual([]);
  });

  it("deletes nothing without a choice", () => {
    const before = files(root);
    expect(takeOut(root, []).folder).toBeNull();
    expect(files(root).filter((f) => !/open\.(lock|json)/.test(f))).toEqual(before);
  });

  it("never follows a link to somewhere else", () => {
    put(path.join(dir, "elsewhere", "important.txt"), "important");
    rmSync(at("workspace", "data", "drafts"), { recursive: true });
    symlinkSync(path.join(dir, "elsewhere"), at("workspace", "data", "drafts"), "junction");
    const { folder } = takeOut(root, ["jobs", "cv", "keys", "signIns"]);
    expect(files(path.join(dir, "elsewhere"))).toEqual(["important.txt"]);
    expect(existsSync(path.join(folder!, "data", "drafts"))).toBe(false);
  });

  it("stops while the data is open, and changes nothing", () => {
    const before = files(root);
    // The lock is SQLite's: within one program too, a second connection has to wait.
    const release = holdData(at("workspace"));
    expect(() => takeOut(root, ["jobs", "cv", "keys", "signIns"])).toThrow(CantRemove);
    release();
    expect(files(root).filter((f) => !/open\.(lock|json)/.test(f))).toEqual(before);
    expect(leaks(at("workspace"))).toHaveLength(2);
  }, 15_000);

  it.runIf(process.platform === "win32")("puts everything back when one file is in use", () => {
    const before = files(root);
    // SQLite keeps a file open the way a browser does.
    const busy = new Database(at("workspace", "data", "apply-browser", "Default", "History"));
    busy.exec("create table x (y)");
    expect(() => takeOut(root, ["jobs", "cv", "signIns"])).toThrow(/Another program is using .*Close Job Hunt/);
    busy.close();
    expect(files(root).filter((f) => !/open\.(lock|json)|History/.test(f))).toEqual(before);
    expect(leaks(at("workspace"))).toHaveLength(2);
    expect(readdirSync(root).filter((n) => n.startsWith("Deleted"))).toEqual([]);
  });

  it("answers the uninstaller in a file it can read", () => {
    const answer = path.join(dir, "answer.ini");
    const tsx = createRequire(import.meta.url).resolve("tsx/cli");
    const ran = spawnSync(process.execPath, [tsx, "src/data/remove-main.ts", "take", root, answer, "cv"], { encoding: "utf8" });
    expect(ran.stderr).toBe("");
    const said = readFileSync(answer, "utf16le");
    expect(said).toContain("[answer]\r\nok=1\r\n");
    expect(said).toMatch(/\r\nfolder=.*Deleted from Job Hunt /);
  }, 30_000);
});
