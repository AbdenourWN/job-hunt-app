/**
 * Your profile and CV as the editors start from them. A file that fails the check opens with what could be read,
 * so you can fix it there; its problem comes back worded for you.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { looseForm, toForm, type CvForm } from "./cv-form";
import { DETAILED_FILE, hasDetailedCv, loadCv, loadProfile, privateDir, ProfileError } from "./load";
import { parseProfile, SUGGESTED_SECTIONS, type ProfileDoc } from "./sections";

/** A JSON file's value, or null when it's missing or not JSON. */
function readJsonOrNull(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** `detailed` is your detailed resume, or null while you have none. */
export function editorData(): { profile: ProfileDoc; cv: CvForm; detailed: CvForm | null; problems: string[] } {
  const problems: string[] = [];
  let profile: ProfileDoc;
  try {
    profile = parseProfile(loadProfile());
  } catch (err) {
    if (!(err instanceof ProfileError)) throw err;
    problems.push(err.message);
    profile = { intro: "", sections: SUGGESTED_SECTIONS.map((s) => ({ title: s.title, body: "" })) };
  }
  let cv: CvForm;
  try {
    cv = toForm(loadCv());
  } catch (err) {
    if (!(err instanceof ProfileError)) throw err;
    problems.push(err.message);
    cv = looseForm(readJsonOrNull(path.join(privateDir(), "cv.json")));
  }
  let detailed: CvForm | null = null;
  if (hasDetailedCv()) {
    try {
      detailed = toForm(loadCv(DETAILED_FILE));
    } catch (err) {
      if (!(err instanceof ProfileError)) throw err;
      problems.push(err.message);
      detailed = looseForm(readJsonOrNull(path.join(privateDir(), DETAILED_FILE)));
    }
  }
  return { profile, cv, detailed, problems };
}
