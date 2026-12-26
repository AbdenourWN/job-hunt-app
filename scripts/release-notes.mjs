/** Prints what CHANGELOG.md says about one version: node scripts/release-notes.mjs 0.8.0. It fails when that says nothing. */
import { readFileSync } from "node:fs";
import path from "node:path";

const version = process.argv[2];
const text = readFileSync(path.join(import.meta.dirname, "..", "CHANGELOG.md"), "utf8");
const part = text.split(/^## /m).find((p) => p.split("\n")[0].trim() === version);
const notes = part?.split("\n").slice(1).join("\n").trim();
if (!notes) {
  console.error(`CHANGELOG.md has no "## ${version}" with text under it.`);
  process.exit(1);
}
console.log(notes);
