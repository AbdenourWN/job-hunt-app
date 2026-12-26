/** What the review page starts from: your files as they are, and what the AI read from a resume, if any. */
import type { AppDb } from "@/db/client";
import type { ProfileImport } from "@/db/imports";
import { getRun } from "@/db/runs";
import { aboutOf } from "@/search/about";
import { editorData } from "./editor-data";
import { draftCv, draftProfile, SavedAnswer, writtenSummaries } from "./import";
import type { CvForm } from "./cv-form";
import type { Side } from "./review";

export interface ReviewData {
  mine: Side & { detailed: CvForm | null };
  /** What the AI read. Null when you're editing your own files. */
  draft: Side | null;
  /** The summaries the AI wrote itself. */
  written: string[];
  /** What the resume doesn't say. */
  questions: string[];
}

/** Your own files, with nothing to compare them to. */
export function ownData(db: AppDb): ReviewData {
  const { cv, profile, detailed } = editorData();
  return { mine: { cv, profile, detailed, background: aboutOf(db).background ?? "" }, draft: null, written: [], questions: [] };
}

/** Where an imported resume stands: still being read, read, or what went wrong. */
export type ImportState = { kind: "reading"; label: string } | { kind: "failed"; error: string } | { kind: "ready"; data: ReviewData };

export function importState(db: AppDb, imported: ProfileImport): ImportState {
  const run = imported.runId ? getRun(db, imported.runId) : undefined;
  if (imported.draft) {
    const parsed = SavedAnswer.safeParse(imported.draft);
    if (!parsed.success) return { kind: "failed", error: "The AI's answer didn't have the expected shape." };
    const a = parsed.data;
    return { kind: "ready", data: { ...ownData(db), draft: { cv: draftCv(a), profile: draftProfile(a), background: a.background.trim().slice(0, 200) }, written: writtenSummaries(a), questions: a.questions } };
  }
  if (run && (run.status === "queued" || run.status === "running"))
    return { kind: "reading", label: run.status === "queued" ? (run.waitUntil ? "Waiting for your AI's limit to reset" : "About to start") : (run.progress?.label ?? "Reading your resume") };
  return { kind: "failed", error: run?.error ?? "It wasn't read." };
}
