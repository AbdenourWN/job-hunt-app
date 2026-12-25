import { existsSync, mkdirSync, mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recycleFolders, toTrash } from "./folder";

let base: string;
let root: string;

beforeEach(() => {
  base = mkdtempSync(path.join(os.tmpdir(), "job-hunt-folders-"));
  root = path.join(base, "drafts");
  for (const dir of [root, path.join(root, "1-acme"), path.join(root, "2-globex"), path.join(base, "outside")]) mkdirSync(dir);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("sending drafts' folders to the Recycle Bin", () => {
  it("only touches folders directly inside the drafts folder, and counts what stayed", async () => {
    const recycle = vi.fn(async (dirs: string[]) => rmSync(dirs[0], { recursive: true }));

    const left = await recycleFolders(["1-acme", "2-globex", "missing", "../outside", path.join(base, "outside")], root, recycle);

    expect(recycle).toHaveBeenCalledExactlyOnceWith([path.join(root, "1-acme"), path.join(root, "2-globex")]);
    expect(left).toBe(1);
    expect(existsSync(path.join(base, "outside"))).toBe(true);
  });

  it("says the folders stayed when the Recycle Bin refuses, without failing", async () => {
    expect(await recycleFolders(["1-acme"], root, async () => Promise.reject(new Error("refused")))).toBe(1);
  });

  it("moves them to a Mac's or a Linux desktop's Trash, with the way back", () => {
    vi.stubEnv("XDG_DATA_HOME", "");
    const at = new Date("2026-12-25T10:00:00Z");
    toTrash([path.join(root, "1-acme"), path.join(root, "gone")], "linux", base, at);
    const trash = path.join(base, ".local", "share", "Trash");
    expect(readdirSync(path.join(trash, "files"))).toEqual([`1-acme ${at.getTime()}`]);
    // Nothing is noted about a folder that couldn't be moved.
    expect(readdirSync(path.join(trash, "info"))).toEqual([`1-acme ${at.getTime()}.trashinfo`]);
    expect(readFileSync(path.join(trash, "info", `1-acme ${at.getTime()}.trashinfo`), "utf8")).toMatch(/^\[Trash Info\]\nPath=.*\/drafts\/1-acme\nDeletionDate=2026-12-2\dT\d\d:\d\d:00\n$/);

    toTrash([path.join(root, "2-globex")], "darwin", base, at);
    expect(readdirSync(path.join(base, ".Trash"))).toEqual([`2-globex ${at.getTime()}`]);
    expect(readdirSync(root)).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("does nothing with no folders to send", async () => {
    const recycle = vi.fn(async () => undefined);
    expect(await recycleFolders([], root, recycle)).toBe(0);
    expect(recycle).not.toHaveBeenCalled();
  });
});
