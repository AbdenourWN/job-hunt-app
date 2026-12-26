"use server";
/** Settings, Your data: how often it is backed up, where, and a backup now. Settings, Updates: looking for new versions. */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { refresh } from "next/cache";
import { z } from "zod";
import { defaultBackupFolder, folderProblem } from "@/data/backup";
import { getDb } from "@/db/client";
import { queueOnce } from "@/db/runs";
import { BACKUP_EVERY, setSetting } from "@/db/settings";

const Backup = z.object({ every: z.enum(BACKUP_EVERY), folder: z.string().trim().max(500) });

/** Saves both. The folder is made now, so one that can't be written shows here. Returns what's wrong, or null. */
export async function saveBackup(input: z.input<typeof Backup>): Promise<string | null> {
  const v = Backup.parse(input);
  const usual = defaultBackupFolder();
  const folder = v.folder ? path.normalize(v.folder) : usual;
  if (v.every !== "off") {
    const problem = folderProblem(folder);
    if (problem) return problem;
    try {
      mkdirSync(folder, { recursive: true });
    } catch (err) {
      return `That folder can't be made (${(err as NodeJS.ErrnoException).code ?? "unknown error"}). Pick another one.`;
    }
  }
  setSetting(getDb(), "backup", { every: v.every, folder: folder === usual ? null : folder });
  refresh();
  return null;
}

export async function saveUpdateCheck(on: boolean) {
  setSetting(getDb(), "updateCheck", z.boolean().parse(on));
  refresh();
}

export async function backUpNow() {
  queueOnce(getDb(), "backup");
  refresh();
}
