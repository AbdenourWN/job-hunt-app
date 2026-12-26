/**
 * Saving your profile and CV from the app. Each save is checked like a load, the previous version is copied
 * to private/history/ first (nothing is ever lost), and the new file replaces the old one in one step, so the
 * worker never reads half a file.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Cv } from "./cv";
import { DETAILED_FILE, headerOf, loadCv, privateDir, ProfileError } from "./load";

/** A problem with one field, at its place in the CV ("experience.0.lines.2"), for the editor to show beside it. */
export interface FieldIssue {
  path: string;
  message: string;
}

export const MAX_PROFILE_CHARS = 20_000;

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

/** Writes a file in private/, after copying the old one to private/history/. Returns false when nothing changed. */
function replace(file: string, text: string): boolean {
  const dir = privateDir();
  const target = path.join(dir, file);
  const old = existsSync(target) ? readFileSync(target, "utf8") : null;
  if (old === text) return false;
  mkdirSync(dir, { recursive: true });
  if (old !== null) {
    const history = path.join(dir, "history");
    mkdirSync(history, { recursive: true });
    const { name, ext } = path.parse(file);
    writeFileSync(path.join(history, `${name}-${stamp()}${ext}`), old, "utf8");
  }
  const temp = `${target}.saving`;
  writeFileSync(temp, text, "utf8");
  renameSync(temp, target);
  return true;
}

export type SaveResult = { ok: true; changed: boolean } | { ok: false; issues: FieldIssue[] };

/** Saves the profile text the AI reads. `write` false only checks it. */
export function saveProfileText(markdown: string, write = true): SaveResult {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  const body = text.replace(/^#\s.*$/m, "").trim();
  if (!body) return { ok: false, issues: [{ path: "", message: "The profile is empty: the AI needs it to judge each job." }] };
  if (text.length > MAX_PROFILE_CHARS) return { ok: false, issues: [{ path: "", message: `The profile is too long (${text.length} characters, at most ${MAX_PROFILE_CHARS}): every fit check sends it.` }] };
  return { ok: true, changed: write && replace("profile.md", `${text}\n`) };
}

/** Saves the CV after checking it against the CV shape; each problem comes back with its field. `write` false only checks it. */
export function saveCvData(input: unknown, write = true): SaveResult {
  const parsed = Cv.safeParse(input);
  if (!parsed.success) return { ok: false, issues: issuesOf(parsed.error) };
  return { ok: true, changed: write && replace("cv.json", `${JSON.stringify(parsed.data, null, 2)}\n`) };
}

/** Saves your profile and CV together: when one has a problem, neither is written. `write` false only checks them. */
export function saveProfileAndCv(markdown: string, cv: unknown, write = true): SaveResult {
  const profile = saveProfileText(markdown, false);
  const data = saveCvData(cv, false);
  const issues = [...(data.ok ? [] : data.issues), ...(profile.ok ? [] : profile.issues.map((i) => ({ ...i, path: "profile" })))];
  if (issues.length) return { ok: false, issues };
  const saved = [saveCvData(cv, write), saveProfileText(markdown, write)];
  return { ok: true, changed: saved.some((s) => s.ok && s.changed) };
}

/** The most text a detailed resume can hold, about 12 pages: every tailored draft sends it whole. */
export const MAX_DETAILED_CHARS = 40_000;

/** Saves your detailed resume. Your name, headline and contact details come from your CV; every line is there to write from. `write` false only checks it. */
export function saveDetailedCv(input: unknown, write = true): SaveResult {
  let header;
  try {
    header = headerOf(loadCv());
  } catch (err) {
    if (err instanceof ProfileError) return { ok: false, issues: [{ path: "", message: "Save your CV first: your detailed resume takes your name and contact details from it." }] };
    throw err;
  }
  const given = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const all = (list: unknown) => (Array.isArray(list) ? list.map((e) => ({ ...e, show: Math.max(1, Array.isArray(e?.lines) ? e.lines.length : 1) })) : list);
  const parsed = Cv.safeParse({ ...given, ...header, experience: all(given.experience), projects: all(given.projects) });
  if (!parsed.success) return { ok: false, issues: issuesOf(parsed.error) };
  const text = JSON.stringify(parsed.data, null, 2);
  if (text.length > MAX_DETAILED_CHARS) return { ok: false, issues: [{ path: "", message: `It is too long (${text.length} characters, at most ${MAX_DETAILED_CHARS}): every tailored draft sends it.` }] };
  return { ok: true, changed: write && replace(DETAILED_FILE, `${text}\n`) };
}

export function issuesOf(error: z.ZodError): FieldIssue[] {
  return error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
}
