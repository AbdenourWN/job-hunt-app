/**
 * Tectonic turns the CV's and the letter's LaTeX into PDFs. It is one program file in tools/ (scripts/get-tectonic.mjs
 * downloads it; the desktop program brings its own), and it reads its fonts and packages from tools/latex.zip, so it
 * never goes online and nothing has to be installed.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { homePath } from "@/lib/home";

const tool = (name: string) => path.join(/* turbopackIgnore: true */ process.cwd(), "tools", name);

export const tectonicExe = () => tool(process.platform === "win32" ? "tectonic.exe" : "tectonic");
const latexFiles = () => tool("latex.zip");

/** Whether PDFs can be made here. */
export const canMakePdfs = () => existsSync(tectonicExe()) && existsSync(latexFiles());

/** Its options: only the files in the zip, none of LaTeX's risky features, and its log beside the PDF. */
export const tectonicArgs = (file: string) => ["--untrusted", "--keep-logs", "--color", "never", "--bundle", pathToFileURL(latexFiles()).href, file];

/** Where it keeps what it prepares on its first run (about 25 MB, a second or two): deleting it is safe. */
export const tectonicEnv = () => ({ ...process.env, TECTONIC_CACHE_DIR: homePath("data", "latex-cache") });
