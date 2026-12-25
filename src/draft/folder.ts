/** Where drafts' files live, for the worker that writes them and the web app that shows them. */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const DRAFTS_DIR = () => process.env.JOB_HUNT_DRAFTS ?? path.join(process.cwd(), "data", "drafts");

/** A folder directly inside the drafts folder, or null: a folder name can never point anywhere else on the disk. */
function insideDrafts(folder: string, root: string): string | null {
  const base = path.resolve(root);
  const dir = path.resolve(base, folder);
  return path.dirname(dir) === base ? dir : null;
}

/** A draft's CV or letter PDF, or null when it isn't there. */
export function draftPdf(folder: string, kind: "cv" | "letter", root = DRAFTS_DIR()): string | null {
  const dir = insideDrafts(folder, root);
  if (!dir || !existsSync(dir)) return null;
  const end = kind === "cv" ? " - CV.pdf" : " - Cover Letter.pdf";
  const name = readdirSync(dir).find((f) => f.endsWith(end));
  return name ? path.join(dir, name) : null;
}

// The paths travel in the environment, so a company's name in a folder can never become part of the command.
const TO_RECYCLE_BIN = `Add-Type -AssemblyName Microsoft.VisualBasic
foreach ($p in ($env:JH_FOLDERS | ConvertFrom-Json)) {
  try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch {}
}`;

/**
 * Moves folders to the Trash of a Mac (~/.Trash) or a Linux desktop (the freedesktop.org layout: the folder in files/,
 * and where it came from in info/, so the file manager can put it back). A move across disks fails, and it stays.
 */
export function toTrash(dirs: string[], platform: NodeJS.Platform = process.platform, home = os.homedir(), now = new Date()) {
  const mac = platform === "darwin";
  const trash = mac ? path.join(home, ".Trash") : path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "Trash");
  const files = mac ? trash : path.join(trash, "files");
  mkdirSync(files, { recursive: true, mode: 0o700 });
  if (!mac) mkdirSync(path.join(trash, "info"), { recursive: true, mode: 0o700 });
  for (const dir of dirs) {
    // The time in the name: a folder of the same name may be in the Trash already.
    const name = `${path.basename(dir)} ${now.getTime()}`;
    const info = path.join(trash, "info", `${name}.trashinfo`);
    try {
      if (!mac) writeFileSync(info, `[Trash Info]\nPath=${dir.split(path.sep).map(encodeURIComponent).join("/")}\nDeletionDate=${localTime(now)}\n`, { flag: "wx" });
      renameSync(dir, path.join(files, name));
    } catch {
      if (!mac) rmSync(info, { force: true });
    }
  }
}

/** "2026-12-25T14:05:00" on this computer's clock, as the Trash wants it. */
const localTime = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);

async function toRecycleBin(dirs: string[]) {
  if (process.platform !== "win32") return toTrash(dirs);
  await run("powershell", ["-NoProfile", "-NonInteractive", "-Command", TO_RECYCLE_BIN], { timeout: 120_000, windowsHide: true, env: { ...process.env, JH_FOLDERS: JSON.stringify(dirs) } });
}

/** Sends drafts' folders to the Recycle Bin (the Trash on a Mac or Linux), so their PDFs can still be got back. Returns how many are still in place. */
export async function recycleFolders(folders: string[], root = DRAFTS_DIR(), recycle = toRecycleBin): Promise<number> {
  const dirs = folders.flatMap((f) => {
    const dir = insideDrafts(f, root);
    return dir && existsSync(dir) ? [dir] : [];
  });
  for (let i = 0; i < dirs.length; i += 100) await recycle(dirs.slice(i, i + 100)).catch(() => undefined);
  return dirs.filter((d) => existsSync(d)).length;
}

/**
 * The PDF's first page as a PNG, drawn by pdftoppm (it comes with MiKTeX), so the screens can show it in
 * any browser. Nothing is written in the draft's folder: the image is made in a temporary folder each time.
 */
export async function pdfPreview(pdf: string): Promise<Buffer> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "job-hunt-preview-"));
  try {
    await run("pdftoppm", ["-png", "-r", "144", "-singlefile", pdf, path.join(dir, "page")], { timeout: 20_000 });
    return readFileSync(path.join(dir, "page.png"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
