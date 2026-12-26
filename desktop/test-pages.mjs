/**
 * Windows: works the installer's and the uninstaller's pages the way a person does, on a desktop no screen shows.
 *
 *   node desktop/test-pages.mjs desktop/dist-test/Job-Hunt-Setup-0.9.0.exe [folder for pictures]
 *
 * Only for the twin, "Job Hunt Test" (npm run dist:twin, in desktop/), with invented data in the twin's own folder and
 * backups in a throwaway one. It proves that the program refuses a folder with anything in it, and that the uninstaller
 * deletes what was ticked and nothing else.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { hiddenDesktop, sleep } from "./drive.mjs";

const NAME = "Job Hunt Test";
const setup = path.resolve(process.argv[2] ?? "");
const pictures = process.argv[3] && path.resolve(process.argv[3]);
if (process.platform !== "win32" || !setup.endsWith(".exe") || !existsSync(setup)) throw new Error("Give the twin installer's path, on Windows.");
if (pictures) mkdirSync(pictures, { recursive: true });

const ps = (script) => spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" }).stdout.trim();
if (!ps(`(Get-Item -LiteralPath '${setup.replaceAll("'", "''")}').VersionInfo.ProductName`).startsWith(NAME)) throw new Error(`This only works with the twin, ${NAME}: it deletes data.`);
const KEYS = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const entry = () => ps(`(Get-ChildItem ${KEYS} | Where-Object { $_.GetValue('DisplayName') -match '^${NAME}( \\d|$)' }).PSPath`);
const pretend = (version) => ps(`Set-ItemProperty -LiteralPath '${entry()}' -Name DisplayVersion -Value '${version}'`);
const data = path.join(process.env.APPDATA, NAME);
if (entry() || existsSync(data)) throw new Error(`${NAME} is installed or has data here, from a test that stopped: remove it first.`);

const temp = mkdtempSync(path.join(os.tmpdir(), "job-hunt-pages-"));
const apps = path.join(temp, "Apps");
const folder = path.join(apps, NAME);
const program = path.join(folder, `${NAME}.exe`);
const remover = path.join(folder, `Uninstall ${NAME}.exe`);
const put = (file, text) => (mkdirSync(path.dirname(file), { recursive: true }), writeFileSync(file, text));
/** Every file under a folder, with what is in it. */
const files = (at) => (existsSync(at) ? Object.fromEntries(readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(at, path.join(e.parentPath, e.name)).replaceAll("\\", "/"), createHash("md5").update(readFileSync(path.join(e.parentPath, e.name))).digest("hex")]).sort()) : {});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const link = (where) => existsSync(path.join(ps(`[Environment]::GetFolderPath('${where}')`), `${NAME}.lnk`));

let failed = 0;
const check = (what, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const d = await hiddenDesktop();
let taken = 0;
const shot = async (name) => pictures && d.shot(path.join(pictures, `${String(++taken).padStart(2, "0")} ${name}.png`));
const next = async () => (await d.button("Next"))?.enabled;
const says = async () => (await d.look()).says;
/** Waits until it closed, and gives its exit code. */
async function over() {
  await d.gone(60_000);
  for (let i = 0; i < 100 && (await d.ended()) === -1; i++) await sleep(200);
  return d.ended();
}
const quietly = (exe, args) => spawnSync(exe, args, { windowsVerbatimArguments: true, argv0: `"${exe}"`, timeout: 120_000 }).status;
const install = () => existsSync(program) || quietly(setup, ["/S", `/D=${folder}`]);

// The invented data, made once and copied for each case.
const made = path.join(temp, "made");
const backups = path.join(made, "backups");
const tsx = path.join(import.meta.dirname, "..", "node_modules", "tsx", "dist", "cli.mjs");
mkdirSync(path.join(made, "workspace", "private"), { recursive: true });
const seeded = spawnSync(process.execPath, [tsx, path.join(import.meta.dirname, "..", "scripts", "seed-draft.ts"), "--keys"], { env: { ...process.env, JOB_HUNT_HOME: path.join(made, "workspace") }, encoding: "utf8", cwd: path.join(import.meta.dirname, "..") });
if (seeded.status !== 0) throw new Error(`The invented data couldn't be made: ${seeded.stderr}`);
put(path.join(made, "workspace", "data", "drafts", "1-acme", "Test Person - CV.pdf"), "%PDF");
put(path.join(made, "workspace", "data", "apply-browser", "Default", "Cookies"), "signed in");
const MINE = ["mine.txt", "workspace/data/my notes.txt"];
const DB = "workspace/data/job-hunt.db";
function fresh() {
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  rmSync(backups, { recursive: true, force: true });
  cpSync(path.join(made, "workspace"), path.join(data, "workspace"), { recursive: true });
  for (const f of MINE) put(path.join(data, f), "mine");
}
const left = () => Object.keys(files(data));
const secrets = (at) => Object.keys(files(at)).filter((f) => readFileSync(path.join(at, f)).includes("test-secret-"));

/** What the test put in the Recycle Bin, by where it came from. */
const BIN = `(New-Object -ComObject Shell.Application).Namespace(10).Items() | Where-Object { $_.ExtendedProperty('System.Recycle.DeletedFrom') -eq '${data}' -and $_.Name -like 'Deleted from Job Hunt *' }`;
const binned = () => ps(`${BIN} | ForEach-Object { $_.Path }`).split(/\r?\n/).filter(Boolean);
function emptyMine() {
  for (const at of binned()) {
    rmSync(at, { recursive: true, force: true });
    rmSync(path.join(path.dirname(at), path.basename(at).replace(/^\$R/, "$I")), { force: true });
  }
}

/** Opens the uninstaller, ticks these, and answers how it went. */
async function remove(ticks, { backup = true, name } = {}) {
  await d.start(remover);
  await d.page(`Remove ${NAME}?`);
  if (name) await shot("remove - welcome");
  await d.click("Next");
  await d.page("What else should go?");
  if (name) await shot("remove - nothing ticked");
  for (const t of ticks) await d.click(t);
  if (ticks.length && !backup) await d.click("Make a last backup first");
  if (name) await shot(`remove - ${name}`);
  await d.click("Remove");
}
const JOBS = "Jobs, drafts and application history";
const CV = "CV and profile";
const SECRET = "Saved AI keys, email password and Gmail connection";
const SIGNINS = "Sign-ins in the browser that fills forms";
async function removed(name) {
  await d.page(`${NAME} is removed`, 90_000);
  if (name) await shot(`remove - done, ${name}`);
  const said = await says();
  await d.click("Close");
  await over();
  check("  the program is gone", !existsSync(program) && !entry());
  return said;
}

try {
  console.log("Installing by its pages");
  put(path.join(temp, "full", NAME, "letter.txt"), "mine");
  put(path.join(temp, "file", NAME), "mine");
  mkdirSync(path.join(temp, "elsewhere"));
  mkdirSync(path.join(temp, "link"));
  symlinkSync(path.join(temp, "elsewhere"), path.join(temp, "link", NAME), "junction");
  const before = files(temp);
  await d.start(setup);
  await d.page(`Welcome to ${NAME}`);
  await shot("install - welcome");
  await d.click("Next");
  await d.page("a folder of its own here");
  await shot("install - folder");
  check("the usual folder is fine as it is", await next());
  const refused = [
    ["a folder with other files", path.join(temp, "full"), "already has other files"],
    ["a file", path.join(temp, "file"), "There is a file"],
    ["a link", path.join(temp, "link"), "link to another folder"],
    ["the folder of your data", path.join(data, "x"), "where your jobs and CV are kept"],
    ["Windows' own folder", process.env.WINDIR, "belongs to Windows"],
    ["a network folder", "\\\\server\\share", "whole path"],
    ["half a path", "Apps", "whole path"],
    ["no path", "", "whole path"],
    ["a drive that isn't there", `${[..."QXYZWV"].find((l) => !existsSync(`${l}:\\`))}:\\Apps`, "isn't a disk"],
    ["a path that is too long", `C:\\${"a".repeat(170)}`, "too long"],
  ];
  for (const [what, at, why] of refused) {
    await d.type(at);
    check(`refuses ${what}`, (await says()).includes(why) && !(await next()));
    if (what === "a folder with other files") await shot("install - refused");
  }
  await d.type(`${apps}\\..\\Apps\\`);
  check("adds its own folder to the one you give", (await says()).includes(`It goes in ${folder}`) && (await next()));
  await d.click("Next");
  await d.page("Shortcuts");
  await shot("install - shortcuts");
  await d.click("Back");
  await d.page("a folder of its own here");
  check("and remembers it when you go back", (await says()).includes(folder));
  await d.click("Cancel");
  await over();
  check("Cancel changes nothing", same(files(temp), before) && !entry() && !existsSync(apps));

  await d.start(setup);
  await d.page(`Welcome to ${NAME}`);
  await d.click("Next");
  await d.page("a folder of its own here");
  await d.type(apps);
  await d.click("Next");
  await d.page("Shortcuts");
  await d.click("Desktop");
  await d.click("Install");
  await d.page("Copying the program");
  await sleep(1500);
  await shot("install - installing");
  await d.page(`${NAME} is ready`, 120_000);
  await shot("install - done");
  check("says where your data is kept", (await says()).includes(data));
  await d.click(`Open ${NAME} now`);
  await d.click("Finish");
  const code = await over();
  check(`installs where you chose${code ? `, but ended with ${code}` : ""}`, code === 0 && existsSync(program) && existsSync(remover));
  check("makes only the shortcut that stayed ticked", link("Programs") && !link("Desktop"));
  if (failed) throw new Error("It isn't installed, so the rest would prove nothing.");

  console.log("Installing again");
  put(path.join(folder, "letter.txt"), "mine");
  await d.start(setup);
  await d.page("is already here");
  await shot("install - same version");
  await d.click("Cancel");
  await over();
  pretend("99.0.0");
  await d.start(setup);
  await d.page("You have a newer one");
  await shot("install - older than yours");
  check("never replaces a newer one", !(await next()));
  await d.click("Cancel");
  await over();
  pretend("0.8.0");
  await d.start(setup);
  await d.page("You have version 0.8.0");
  await shot("install - update");
  await d.click("Update");
  await d.page("is up to date", 120_000);
  await shot("install - updated");
  await d.click(`Open ${NAME} now`);
  await d.click("Finish");
  await over();
  check("updates in the same folder, without asking for one", existsSync(program) && !link("Desktop"));
  check("and leaves a file of yours in it", readFileSync(path.join(folder, "letter.txt"), "utf8") === "mine");

  console.log("Removing it, with nothing ticked");
  fresh();
  let was = files(data);
  await d.start(remover);
  await d.page(`Remove ${NAME}?`);
  await d.click("Cancel");
  await over();
  check("Cancel changes nothing", existsSync(program) && same(files(data), was));
  const env = { ...process.env, JOB_HUNT_HIDDEN: "1", JOB_HUNT_HOME: path.join(temp, "running") };
  const open = spawn(program, [`--user-data-dir=${path.join(temp, "profile")}`], { env, stdio: "ignore" });
  await sleep(4000);
  await remove([]);
  await d.page("is open. Close it and go on?");
  await shot("remove - it is open");
  await d.click("Cancel");
  await over();
  check("asks before it closes the program, and Cancel leaves it open", open.exitCode === null && existsSync(program));
  await remove([], { name: "nothing" });
  await d.page("is open. Close it and go on?");
  await d.click("OK");
  let said = await removed("nothing");
  check("  it was closed", open.exitCode !== null || open.signalCode !== null);
  check("  EVERYTHING YOU SAVED STAYS", same(files(data), was) && said.includes("Kept\n"));
  check("  and so does your file beside the program", readFileSync(path.join(folder, "letter.txt"), "utf8") === "mine");
  check("  no shortcut stays", !link("Programs") && !link("Desktop"));
  rmSync(folder, { recursive: true, force: true });

  console.log("Removing it, with one thing ticked");
  const cases = [
    [CV, (f) => f.startsWith("workspace/private/") && !f.endsWith("google-oauth.json")],
    [SIGNINS, (f) => f.startsWith("workspace/data/apply-browser/")],
    [SECRET, (f) => f.endsWith("google-oauth.json")],
  ];
  for (const [what, goes] of cases) {
    console.log(`  ${what}`);
    fresh();
    emptyMine();
    was = files(data);
    install();
    await remove([what], { backup: what === CV, name: what });
    said = await removed(what);
    const now = files(data);
    const changed = Object.keys(was).filter((f) => now[f] !== was[f] && !f.startsWith(DB));
    check("  exactly that is gone", changed.length > 0 && changed.every(goes) && Object.keys(was).filter(goes).every((f) => !now[f]) && existsSync(path.join(data, DB)));
    check(what === SECRET ? "  erased, not in the Recycle Bin" : "  it is in the Recycle Bin", binned().length === (what === SECRET ? 0 : 1));
    if (what === SECRET) check("  NO KEY IS LEFT ANYWHERE", secrets(data).length === 0);
    check(what === CV ? "  a backup was made first" : "  no backup when you untick it", existsSync(backups) === (what === CV));
  }

  console.log("Removing it, with everything ticked");
  fresh();
  emptyMine();
  install();
  put(path.join(temp, "project", "data", "moved-to.json"), JSON.stringify({ home: path.join(data, "workspace") }));
  put(path.join(data, "workspace", "data", "shared-with.json"), JSON.stringify([path.join(temp, "project")]));
  await d.start(remover);
  await d.page(`Remove ${NAME}?`);
  await d.click("Next");
  await d.page("The browser version of Job Hunt uses this data too");
  check("warns that the browser version uses it too", true);
  await d.click(JOBS);
  check("the keys go with the jobs, which hold them", (await d.button(SECRET)).on && !(await d.button(SECRET)).enabled);
  await d.click(JOBS);
  check("and not any more once the jobs are unticked", !(await d.button(SECRET)).on && (await d.button(SECRET)).enabled);
  for (const t of [JOBS, CV, SIGNINS]) await d.click(t);
  await shot("remove - everything, shared");
  await d.click("Remove");
  await removed("everything");
  check("  only files the app doesn't know are left", same(left(), [...MINE].sort()));
  check("  the rest is in the Recycle Bin, without a key", binned().length === 1 && secrets(binned()[0]).length === 0 && Object.keys(files(binned()[0])).some((f) => f.endsWith("job-hunt.db")));
  check("  the last backup has the jobs and no key", Object.keys(files(backups)).some((f) => f.endsWith(".db")) && secrets(backups).length === 0);

  console.log("When the last backup can't be made");
  fresh();
  emptyMine();
  install();
  put(backups, "a file, where the folder should go");
  was = files(data);
  await remove([JOBS, CV]);
  await d.page("The last backup couldn't be made", 60_000);
  await shot("remove - no backup");
  await d.click("Cancel");
  await over();
  const now = files(data);
  // The lock it takes while it works is the only thing added.
  check("NOTHING IS DELETED, the program neither", Object.keys(was).every((f) => now[f] === was[f]) && existsSync(program) && binned().length === 0);
  rmSync(backups);

  console.log("Without its pages");
  was = files(data);
  quietly(remover, ["/S"]);
  for (let i = 0; i < 60 && (existsSync(remover) || entry()); i++) await sleep(500);
  check("removes the program and never your data", !existsSync(program) && same(files(data), was));

  console.log("Before anything was saved");
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  install();
  await d.start(remover);
  await d.page("haven't saved anything in it yet");
  await shot("remove - nothing saved");
  await d.click("Remove");
  await removed();
} catch (err) {
  failed++;
  console.log(`FAIL ${err.message}`);
  await shot("stopped here").catch(() => undefined);
}
await d.stop();
emptyMine();
if (failed) console.log(`Kept for a look: ${temp} and ${data}`);
else {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
