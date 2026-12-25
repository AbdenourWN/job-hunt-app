/** The resumes you imported (Settings, Profile) and the AI's drafts of them. */
import { desc, eq } from "drizzle-orm";
import type { AppDb } from "./client";
import { queueRun } from "./runs";
import { profileImports, type ResumeDraft } from "./schema";

export type ProfileImport = typeof profileImports.$inferSelect;

/** Saves a resume's text and queues the run that reads it. */
export function startImport(db: AppDb, source: string, text: string): ProfileImport {
  return db.transaction((tx) => {
    const row = tx.insert(profileImports).values({ source, text }).returning().get();
    const runId = queueRun(tx as unknown as AppDb, "resume", { importId: row.id });
    return tx.update(profileImports).set({ runId }).where(eq(profileImports.id, row.id)).returning().get();
  });
}

export const getImport = (db: AppDb, id: number): ProfileImport | undefined => db.select().from(profileImports).where(eq(profileImports.id, id)).get();

export const latestImport = (db: AppDb): ProfileImport | undefined => db.select().from(profileImports).orderBy(desc(profileImports.id)).limit(1).get();

export function saveDraft(db: AppDb, id: number, draft: ResumeDraft): void {
  db.update(profileImports).set({ draft }).where(eq(profileImports.id, id)).run();
}

/** Queues the run that reads an import again, dropping any old draft. False when there's no such import. */
export function retryImport(db: AppDb, id: number): boolean {
  if (!getImport(db, id)) return false;
  const runId = queueRun(db, "resume", { importId: id });
  db.update(profileImports).set({ runId, draft: null }).where(eq(profileImports.id, id)).run();
  return true;
}
