/**
 * Makes tools/latex.zip: the fonts and LaTeX packages the CV and the letter use, and nothing else. Run it on Windows,
 * online, after changing the packages or the font in src/draft/latex.ts: npx tsx scripts/make-latex-zip.ts
 *
 * Tectonic fetches each file it opens from its own TeX Live copy; what a clean run fetched is what they need.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cvTex, defaultChoice } from "@/draft/cv";
import { testCv } from "@/draft/fakes";
import { letterTex } from "@/draft/letter";
import { tectonicExe } from "@/draft/tectonic";

const work = mkdtempSync(path.join(os.tmpdir(), "job-hunt-latex-zip-"));
const cache = process.argv[2] ?? path.join(work, "cache"); // a cache made before, to skip the slow download
const cv = testCv();
const letter = { company: "Acme", role: "Engineer", greeting: "Dear Acme,", paragraphs: ["One **bold** line.", "Two."] };
writeFileSync(path.join(work, "cv.tex"), cvTex(cv, defaultChoice(cv)));
writeFileSync(path.join(work, "letter.tex"), letterTex(cv, letter, "Berlin", new Date()));
for (const f of ["cv.tex", "letter.tex"]) execFileSync(tectonicExe(), [f], { cwd: work, stdio: "inherit", env: { ...process.env, TECTONIC_CACHE_DIR: cache } });

const data = path.join(cache, "bundles", "data");
const from = path.join(data, readdirSync(data, { withFileTypes: true }).find((e) => e.isDirectory())!.name);
const files = path.join(work, "files");
cpSync(from, files, { recursive: true });
rmSync(path.join(files, "SHA256SUM"), { force: true });
const names = readdirSync(files).sort();
const sum = createHash("sha256");
for (const n of names) sum.update(n).update(readFileSync(path.join(files, n)));
writeFileSync(path.join(files, "SHA256SUM"), sum.digest("hex")); // Tectonic asks for it, and prepares again when it changes
const zip = path.join(import.meta.dirname, "..", "tools", "latex.zip");
rmSync(zip, { force: true });
execFileSync(path.join(process.env.SystemRoot!, "System32", "tar.exe"), ["-a", "-cf", zip, ...["SHA256SUM", ...names]], { cwd: files });
rmSync(work, { recursive: true, force: true });
console.log(`tools/latex.zip: ${names.length} files`);
