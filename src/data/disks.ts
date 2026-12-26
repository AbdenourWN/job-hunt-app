/** Folders to suggest for backups: your Documents, and one on each other disk that is there now. */
import { access } from "node:fs/promises";
import path from "node:path";
import { BACKUP_FOLDER, defaultBackupFolder } from "./backup";

const there = (root: string) => Promise.race([access(root).then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 400))]);

export async function backupPlaces(): Promise<{ label: string; folder: string }[]> {
  const usual = defaultBackupFolder();
  const places = [{ label: "Documents", folder: usual }];
  if (process.platform !== "win32") return places;
  const own = path.parse(usual).root.toUpperCase();
  const roots = [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `${l}:\\`).filter((r) => r !== own);
  const found = await Promise.all(roots.map(there));
  return [...places, ...roots.filter((_, i) => found[i]).map((r) => ({ label: `Disk ${r.slice(0, 2)}`, folder: path.join(r, BACKUP_FOLDER) }))];
}
