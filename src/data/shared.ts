/**
 * Which browser versions use this data. Each project folder has a note saying where its data moved (MOVED_NOTE); this is
 * the way back, so the desktop program's uninstaller can warn before it deletes what another version still uses.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { movedTo } from "@/lib/home";

export const SHARED_LIST = path.join("data", "shared-with.json");
const same = (a: string, b: string) => path.relative(path.resolve(a), path.resolve(b)) === "";

function listed(home: string): string[] {
  try {
    const list: unknown = JSON.parse(readFileSync(path.join(home, SHARED_LIST), "utf8"));
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers that this project folder uses the data in `home`. */
export function noteSharing(home: string, project: string) {
  const known = listed(home);
  if (same(home, project) || known.some((p) => same(p, project)) || !existsSync(path.join(home, "data"))) return;
  writeFileSync(path.join(home, SHARED_LIST), JSON.stringify([...known, path.resolve(project)], null, 2));
}

/** The project folders that still use the data in `home`. */
export const sharedBy = (home: string): string[] =>
  listed(home).filter((project) => {
    try {
      const to = movedTo(project);
      return to !== null && same(to, home);
    } catch {
      return false;
    }
  });
