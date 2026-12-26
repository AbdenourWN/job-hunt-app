/**
 * What the desktop program's uninstaller runs before it removes the program (desktop/installer.nsh):
 *   remove.cjs look <folder in AppData> <answer file>
 *   remove.cjs backup <folder> <answer file>
 *   remove.cjs take <folder> <answer file> jobs,cv,keys,signIns
 * The answer is an .ini file, which the uninstaller can read by itself; `why` says what went wrong.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { CantRemove, lastBackup, PARTS, shortly, takeOut, whatIsKept, type Part } from "./remove";

const [what, root, answer, chosen = ""] = process.argv.slice(2);
// Only the folder it was given, whatever this computer's settings point at.
for (const own of ["JOB_HUNT_DB", "JOB_HUNT_PRIVATE", "JOB_HUNT_DRAFTS", "JOB_HUNT_GOOGLE_OAUTH"]) delete process.env[own];
process.env.JOB_HUNT_HOME = path.join(root, "workspace");
process.env.JOB_HUNT_DESKTOP = "1";

const line = (list: string) => list.charAt(0).toUpperCase() + list.slice(1);
async function main(): Promise<Record<string, string | number | boolean>> {
  if (what === "backup") return { path: await lastBackup(root) };
  if (what === "take") {
    const { folder, deleted, deletedWithoutBin, kept } = takeOut(root, PARTS.filter((p) => chosen.split(",").includes(p)));
    return { folder: folder ?? "", deleted: line(deleted), deletedWithoutBin: line(deletedWithoutBin), kept: line(kept) };
  }
  if (what !== "look") throw new Error(`it doesn't know "${what}"`);
  const k = await whatIsKept(root);
  const each = (of: (p: Part) => string | boolean, name: string) => Object.fromEntries(PARTS.map((p) => [name + p, of(p)]));
  return {
    any: PARTS.some((p) => k.has[p]),
    ...each((p) => k.has[p], "has_"),
    ...each((p) => k.about[p], "about_"),
    jobs: k.jobs.toLocaleString("en-US"),
    drafts: k.drafts.toLocaleString("en-US"),
    lastBackup: k.lastBackup ?? "none",
    backupFolder: k.backupFolder,
    backupShort: shortly(k.backupFolder),
    shared: k.shared,
    everything: line(k.everything),
  };
}

const say = (all: Record<string, string | number | boolean>) => {
  const lines = Object.entries(all).map(([key, v]) => `${key}=${typeof v === "boolean" ? Number(v) : String(v).replace(/[\r\n]+/g, " ")}`);
  writeFileSync(answer, `\ufeff[answer]\r\n${lines.join("\r\n")}\r\n`, "utf16le");
};
main().then(
  (all) => say({ ok: 1, ...all }),
  (err: Error) => say({ ok: 0, why: err instanceof CantRemove ? err.message : `It didn't work: ${err.message}.` }),
);
