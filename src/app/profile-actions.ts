"use server";
/**
 * Settings, Profile tab: saving your profile, your CV and your detailed resume. They stay files in private/ (the worker reads them fresh for
 * every request); each save is checked first and the old version goes to private/history/.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { retryImport, startImport } from "@/db/imports";
import { CV_MODES, setSetting, type CvMode } from "@/db/settings";
import { hasDetailedCv } from "@/profile/load";
import { MAX_RESUME_BYTES, ResumeError, resumeText, tidy } from "@/profile/extract";
import { MAX_RESUME_CHARS } from "@/profile/import";
import { saveCvData, saveDetailedCv, saveProfileText, type SaveResult } from "@/profile/save";
import { formatProfile } from "@/profile/sections";
import { closedNow } from "@/setup/gates";

const Doc = z.object({
  intro: z.string().max(5000),
  sections: z.array(z.object({ title: z.string().max(200), body: z.string().max(10_000) })).max(30),
});

export async function saveProfile(input: z.input<typeof Doc>): Promise<SaveResult> {
  const parsed = Doc.safeParse(input);
  if (!parsed.success) return { ok: false, issues: [{ path: "", message: "Some section is too long or there are too many sections." }] };
  const result = saveProfileText(formatProfile(parsed.data));
  if (result.ok) refresh();
  return result;
}

/** Saves your detailed resume, which Tailored mode writes each job's CV from. */
export async function saveDetailed(input: unknown): Promise<SaveResult> {
  const result = saveDetailedCv(input);
  if (result.ok) refresh();
  return result;
}

/** How drafts make their CV from now on. Tailored needs your detailed resume: returns false without it. */
export async function saveCvMode(mode: CvMode): Promise<boolean> {
  const next = z.enum(CV_MODES).parse(mode);
  if (next === "tailored" && !hasDetailedCv()) return false;
  setSetting(getDb(), "cvMode", next);
  refresh();
  return true;
}

export async function saveCv(input: unknown): Promise<SaveResult> {
  const result = saveCvData(input);
  if (result.ok) refresh();
  return result;
}

/**
 * Starts importing a resume: a file (read here, on this computer, and not kept) or pasted text. The worker's AI
 * then reads it into a draft for you to review. Returns the import's id, or what's wrong with the file.
 */
export async function startResumeImport(form: FormData): Promise<{ id: number } | { error: string }> {
  const closed = await closedNow(getDb(), "resume");
  if (closed) return { error: closed.why };
  // An uploaded file arrives as a File (a Blob with a name); check the shape, not the class, across runtimes.
  const entry = form.get("file");
  const file = entry && typeof entry === "object" && "arrayBuffer" in entry ? (entry as Blob & { name?: string }) : null;
  const pasted = typeof form.get("text") === "string" ? tidy(String(form.get("text"))) : "";
  try {
    let source: string;
    let text: string;
    if (file && file.size > 0) {
      if (file.size > MAX_RESUME_BYTES) return { error: "This file is over 5 MB. Export a smaller PDF, or paste the text." };
      const name = typeof file.name === "string" && file.name ? file.name : "resume";
      source = name.slice(0, 200);
      text = await resumeText(name, new Uint8Array(await file.arrayBuffer()));
    } else if (pasted) {
      if (pasted.replace(/\s/g, "").length < 200) return { error: "That's too little text for a resume: paste all of it." };
      source = "Pasted text";
      text = pasted.slice(0, MAX_RESUME_CHARS);
    } else return { error: "Pick a file or paste your resume's text." };
    const row = startImport(getDb(), source, text);
    refresh();
    return { id: row.id };
  } catch (err) {
    if (err instanceof ResumeError) return { error: err.message };
    throw err;
  }
}

/** Reads an import's text again, after a failed try. */
export async function retryResumeImport(id: number): Promise<void> {
  const db = getDb();
  if (await closedNow(db, "resume")) return refresh();
  if (!Number.isInteger(id) || !retryImport(db, id)) throw new Error("No such import");
  refresh();
}
