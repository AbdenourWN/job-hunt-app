/**
 * Windows: proves that installing, updating and uninstalling touch nothing but the program's own files.
 *
 *   node desktop/test-installer.mjs desktop/dist/Job-Hunt-Setup-0.2.0.exe
 *
 *   node desktop/test-installer.mjs desktop/dist-test/Job-Hunt-Setup-0.5.0.exe "Job Hunt Test"
 *
 * The second is for a computer where Job Hunt is installed: a twin under another name (npm run dist:twin, in desktop/),
 * which never touches the real one. The twin also updates itself to the next version (test-update.mjs).
 *
 * It installs into a throwaway folder, puts other files in it, installs again on top (an update), opens the program
 * hidden, then uninstalls. The pages a person sees are tested by test-pages.mjs. Run it before giving an installer to anyone. It stops if Job Hunt is installed here.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { testUpdate } from "./test-update.mjs";

const setup = path.resolve(process.argv[2] ?? "");
if (process.platform !== "win32" || !setup.endsWith(".exe") || !existsSync(setup)) throw new Error("Give the installer's path, on Windows.");
const NAME = process.argv[3] ?? "Job Hunt";
const ps = (script) => spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" }).stdout.trim();
const installed = () => ps(`Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall, HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | Get-ItemProperty | Where-Object DisplayName -match '^${NAME}( \\d|$)' | ForEach-Object { $_.UninstallString }`);
const running = () => ps(`@(Get-Process '${NAME}' -ErrorAction SilentlyContinue).Count`) !== "0";
if (installed() || running()) throw new Error(`${NAME} is installed or running on this computer: this test would replace it.`);

const temp = mkdtempSync(path.join(os.tmpdir(), "job-hunt-installer-"));
const folder = path.join(temp, "Job Hunt");
// Somebody's own files, some in folders the program has too.
const own = ["letter.txt", "project/.git/config", "project/data/job-hunt.db", "project/private/cv.json", "resources/mine.txt", "resources/app/mine.txt", "locales/mine.txt", "other.dll"];
const putOwn = (at) => {
  for (const f of own) {
    mkdirSync(path.dirname(path.join(at, f)), { recursive: true });
    writeFileSync(path.join(at, f), `mine: ${f}`);
  }
};
const all = () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(folder, path.join(e.parentPath, e.name)).replaceAll("\\", "/"));
const untouched = (at = folder) => own.every((f) => existsSync(path.join(at, f)) && readFileSync(path.join(at, f), "utf8") === `mine: ${f}`);
const saved = path.join(process.env.APPDATA, "Job Hunt");
const savedFiles = () => (existsSync(saved) ? readdirSync(saved, { recursive: true }).sort().join("\n") : "none");
const before = savedFiles();
const updaters = () => readdirSync(process.env.LOCALAPPDATA).filter((n) => /^job-hunt.*-updater$/.test(n)).join(" ");
const updatersBefore = updaters();

let failed = 0;
const check = (what, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
// The folder option is NSIS's own: last, and never in quotes.
const run = (exe, args) => {
  const done = spawnSync(exe, args, { windowsVerbatimArguments: true, argv0: `"${exe}"`, timeout: 120_000 });
  if (done.error) throw done.error;
  return done.status;
};
const wait = async (until) => {
  for (let i = 0; i < 120 && !until(); i++) await new Promise((r) => setTimeout(r, 500));
};
const program = path.join(folder, `${NAME}.exe`);
const remover = path.join(folder, `Uninstall ${NAME}.exe`);

const full = path.join(temp, "full");
putOwn(full);
check("refuses a folder that has other files", run(setup, ["/S", `/D=${full}`]) === 3 && !existsSync(path.join(full, `${NAME}.exe`)) && untouched(full) && !installed());
check("installs", run(setup, ["/S", `/D=${folder}`]) === 0 && existsSync(program) && existsSync(remover));
// Without a real installation, everything below would pass and prove nothing.
if (failed) process.exit(1);
putOwn(folder);
const shipped = all().length;
const smoke = spawnSync(process.execPath, [path.join(import.meta.dirname, "smoke.mjs"), program], { encoding: "utf8" });
console.log(smoke.stdout.trimEnd().replace(/^/gm, "     "));
check("the installed program works", smoke.status === 0);
check("it wrote nothing in its own folder while it ran", all().length === shipped);
check("installs again on top, as an update does", run(setup, ["/S"]) === 0 && existsSync(program));
check("updating left the other files alone", untouched());
if (existsSync(path.join(path.dirname(setup), "next", "latest.yml"))) {
  const version = () => ps(`(Get-Item -LiteralPath '${program}' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion`).replace(/^(\d+\.\d+\.\d+)\.0$/, "$1");
  // The installer writes the uninstaller near its end, and is gone when all is done.
  const settled = () => existsSync(remover) && ps("@(Get-Process 'Job-Hunt-Setup-*' -ErrorAction SilentlyContinue).Count") === "0";
  await testUpdate({ program, setup, check, version, settled, untouched, reinstall: () => run(setup, ["/S"]) });
}
run(remover, ["/S"]);
await wait(() => !existsSync(remover) && !installed());
await new Promise((r) => setTimeout(r, 1500));
check("uninstalls", !existsSync(program) && !installed());
check("UNINSTALLING LEFT THE OTHER FILES ALONE", untouched());
const left = all().filter((f) => !own.includes(f));
check(`none of the program's files stay behind${left.length ? `: ${left.length}, such as ${left.slice(0, 5).join(", ")}` : ""}`, left.length === 0);
check("the installer's own copy is gone too", updaters() === updatersBefore);
check("no shortcuts stay behind", ps(`@(Get-ChildItem ([Environment]::GetFolderPath('Desktop')), ([Environment]::GetFolderPath('Programs')) -Recurse -Filter '${NAME}.lnk' -ErrorAction SilentlyContinue).Count`) === "0");
check("the jobs and CV kept for this account are untouched", savedFiles() === before);
if (!failed) rmSync(temp, { recursive: true, force: true });
else console.log(`Kept for a look: ${temp}`);
process.exit(failed ? 1 : 0);
