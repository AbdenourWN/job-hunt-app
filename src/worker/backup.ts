/** Backs up your data where Settings, Your data says. No AI, no internet. */
import { defaultBackupFolder, makeBackup } from "@/data/backup";
import { getSetting, setSetting } from "@/db/settings";
import { megabytes } from "@/lib/format";
import type { Handler } from "./loop";

export function backupHandler(): Handler {
  return async ({ db, progress }) => {
    const folder = getSetting(db, "backup").folder ?? defaultBackupFolder();
    progress(0, 1, "Copying your data");
    const at = new Date();
    const made = await makeBackup(db, folder, at);
    setSetting(db, "lastBackup", { at: at.toISOString(), folder, path: made.path, bytes: made.bytes });
    progress(1, 1, "Done");
    return `${megabytes(made.bytes)} copied to ${made.path}`;
  };
}
