/**
 * Opens the desktop program without showing it, on empty data, and checks that it works and stops cleanly:
 *
 *   node desktop/smoke.mjs                       the program in development (after node desktop/build.mjs)
 *   node desktop/smoke.mjs "path/to/Job Hunt.exe"  a packaged one
 *   … --shot page.png                            also keeps a picture of the window
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const args = process.argv.slice(2);
const shotAt = args.indexOf("--shot");
const shot = shotAt >= 0 ? args.splice(shotAt, 2)[1] : null;
const { _electron } = createRequire(path.join(here, "..", "package.json"))("playwright-core");
const executablePath = args[0] ? path.resolve(args[0]) : createRequire(import.meta.url)("electron");
const temp = mkdtempSync(path.join(os.tmpdir(), "job-hunt-desktop-"));
const home = path.join(temp, "home");

// Its own data only, whatever this computer's settings point at.
const env = { ...process.env, JOB_HUNT_HOME: home, JOB_HUNT_HIDDEN: "1" };
for (const own of ["JOB_HUNT_DB", "JOB_HUNT_PRIVATE", "JOB_HUNT_DRAFTS", "JOB_HUNT_GOOGLE_OAUTH"]) delete env[own];

let failed = 0;
const check = (what, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const alive = (url) => fetch(url, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);

const launch = (profile, more = {}) =>
  _electron.launch({
    executablePath,
    args: [...(args[0] ? [] : [here]), `--user-data-dir=${path.join(temp, profile)}`, ...(process.env.CI && process.platform === "linux" ? ["--no-sandbox"] : [])],
    env: { ...env, ...more },
    timeout: 60_000,
  });
const tsx = createRequire(path.join(here, "..", "package.json")).resolve("tsx/cli");
/** Runs one of the browser version's own programs on the same data. */
const browserVersion = (file, more) => spawnSync(process.execPath, [tsx, path.join(here, "..", file)], { cwd: path.join(here, ".."), env: { ...env, ...more }, encoding: "utf8" });
const until = async (ok, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) if (await ok()) return true;
  return false;
};

const started = Date.now();
let program = await launch("profile");
try {
  const page = await program.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForURL(/127\.0\.0\.1:\d+\/setup/, { timeout: 90_000 });
  await page.getByRole("heading").first().waitFor();
  const { origin } = new URL(page.url());
  check(`opens on the setup guide, ${((Date.now() - started) / 1000).toFixed(1)} s after starting`, true);
  check("made its own database", existsSync(path.join(home, "data", "job-hunt.db")));
  for (const p of ["/setup", "/setup?step=jobs", "/setup?step=browser"]) {
    await page.goto(origin + p);
    await page.getByRole("heading").first().waitFor();
  }
  await page.goto(`${origin}/setup?step=ai`);
  await page.getByText("An API key", { exact: true }).click();
  check("its buttons work", await until(() => page.getByLabel("Your Claude key").isVisible(), 5000));
  if (shot) await page.screenshot({ path: shot });
  check("shows its logo", await page.locator('img[src*="logo-small"]').first().evaluate((i) => i.complete && i.naturalWidth > 0));
  check("the pages get none of Electron's powers", await page.evaluate(() => typeof require === "undefined" && typeof process === "undefined"));
  // Noted instead of opened, so the test never opens a browser.
  await program.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
  });
  const at = page.url();
  await page.evaluate(() => void window.open("https://example.com/new-tab"));
  await page.evaluate(() => void (location.href = "https://example.com/same-tab"));
  await page.evaluate(() => void window.open("file:///C:/Windows/win.ini"));
  await new Promise((r) => setTimeout(r, 800));
  const opened = await program.evaluate(() => globalThis.opened);
  check("links to other sites go to the everyday browser, and nothing else does", opened.join(" ") === "https://example.com/new-tab https://example.com/same-tab" && page.url() === at && program.windows().length === 1);
  check("no errors in the pages", errors.length === 0 || (console.log(errors), false));
  const log = readFileSync(path.join(home, "data", "desktop.log"), "utf8");
  check("the worker started", log.includes("[worker] started"));
  // An invented draft waiting to be rebuilt, which takes no AI: the whole way from the worker to the page's picture.
  const seeded = browserVersion("scripts/seed-draft.ts");
  if (seeded.status !== 0) throw new Error(`the test draft couldn't be added: ${seeded.stderr}`);
  const get = (at) => fetch(origin + at, { signal: AbortSignal.timeout(20_000) }).then(async (r) => (r.ok && !r.redirected ? Buffer.from(await r.arrayBuffer()) : null), () => null);
  const asked = Date.now();
  let pdf = null;
  while (!pdf && Date.now() - asked < 120_000) {
    await new Promise((r) => setTimeout(r, 300));
    pdf = await get("/drafts/2/cv");
  }
  if (!pdf) console.log(String(await get("/api/runs")).slice(0, 1500), readFileSync(path.join(home, "data", "desktop.log"), "utf8").slice(-1500));
  check(`makes a CV as a PDF, ${((Date.now() - asked) / 1000).toFixed(1)} s the first time`, pdf?.subarray(0, 5).toString() === "%PDF-");
  check("and the letter", (await get("/drafts/2/letter"))?.subarray(0, 5).toString() === "%PDF-");
  const picture = await get("/drafts/2/cv?preview");
  check("shows the CV as a picture", picture?.subarray(1, 4).toString() === "PNG" && picture.length > 20_000);
  // The tour, from Settings: each stop, its end, and back to the page.
  await page.goto(`${origin}/settings`);
  await page.getByRole("button", { name: "Replay the tour" }).click();
  const popUp = page.getByRole("dialog");
  for (let n = 1; n <= 9; n++) {
    await popUp.getByText(`${n} of 9`, { exact: true }).waitFor({ timeout: 10_000 });
    if (n === 1) {
      check("starts the tour with its button in focus", await until(() => page.evaluate(() => document.activeElement?.textContent === "Next"), 5000));
      await page.keyboard.press("Enter");
    } else await popUp.getByRole("button", { name: n < 9 ? /^(Next|Finish later)$/ : "Finish the tour" }).click();
  }
  await popUp.getByRole("button", { name: "Done" }).click();
  const over = await popUp.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false);
  check("shows the tour from Settings, to its end and back", over && (errors.length === 0 || (console.log(errors), false)));
  const backups = path.join(temp, "backups");
  check("backs up the data by itself", await until(() => existsSync(backups) && readdirSync(backups).some((n) => /^Job Hunt [\d-]+ [\d.]+$/.test(n)), 60_000));
  const second = browserVersion("src/db/migrate.ts");
  const refused = second.status === 3 && second.stderr.includes("already open as the desktop program");
  if (!refused) console.log(`status ${second.status}: ${second.stdout}${second.stderr}`, second.error ?? "", readFileSync(path.join(home, "data", "desktop.log"), "utf8").slice(-1500));
  check("the browser version won't open the same data meanwhile, and says why", refused);
  await program.close();
  await new Promise((r) => setTimeout(r, 1500));
  check("everything stops with the window", !(await alive(`${origin}/api/runs`)));

  // A first start on another computer's empty folder, bringing in the backup it just made.
  const [backup] = readdirSync(backups);
  const home2 = path.join(temp, "second", "workspace");
  program = await launch("profile2", { JOB_HUNT_HOME: home2, JOB_HUNT_BRING_IN: path.join(backups, backup) });
  const page2 = await program.firstWindow();
  await page2.waitForURL(/127\.0\.0\.1:\d+\//, { timeout: 60_000 });
  await page2.goto(`${new URL(page2.url()).origin}/jobs/1`);
  check("brings a backup in at the first start", await page2.getByText("Junior Backend Engineer").first().waitFor({ timeout: 20_000 }).then(() => true, () => false));
  await page2.goto(`${new URL(page2.url()).origin}/settings?tab=data`);
  await page2.getByRole("link", { name: "Bring in data" }).click();
  const aside = () => readdirSync(path.join(temp, "second")).filter((n) => n.startsWith("workspace before"));
  check("the button in Settings brings data in again, and sets aside what was there", (await until(() => aside().length === 2, 30_000)) && existsSync(path.join(temp, "second", aside()[1], "data", "job-hunt.db")));
  await page2.waitForURL(/127\.0\.0\.1:\d+\/$/, { timeout: 60_000 });
  check("and the program goes on with it", await until(async () => alive(`${new URL(page2.url()).origin}/api/runs`), 10_000));

  await page2.evaluate(() => void window.open("/drafts/2/cv"));
  await until(() => program.windows().length === 2, 10_000);
  await page2.evaluate(() => void window.open("/drafts/2/letter"));
  const shown = () => program.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => new URL(w.webContents.getURL()).pathname));
  check("PDFs share one extra window", (await until(async () => (await shown()).includes("/drafts/2/letter"), 10_000)) && (await shown()).length === 2);

  // The answers its dialogs get: 0 keeps it open, 1 closes.
  await program.evaluate(({ dialog }) => {
    globalThis.asked = [];
    globalThis.answer = 0;
    dialog.showMessageBox = async (...all) => (globalThis.asked.push(all.at(-1).detail), { response: globalThis.answer });
  });
  const mainWindow = (act) => program.evaluate(({ BrowserWindow }, what) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes("/drafts/"));
    return what === "place" ? w.setBounds({ x: 140, y: 90, width: 1010, height: 720 }) : what === "bounds" ? w.getBounds() : w.close();
  }, act);
  const db = createRequire(path.join(here, "..", "package.json"))("better-sqlite3")(path.join(home2, "data", "job-hunt.db"));
  const task = db.prepare("insert into runs (kind, status, params, progress, queued_at) values ('draft', 'running', '{}', ?, ?)").run(JSON.stringify({ done: 2, total: 5, label: "Drafting for Acme" }), new Date().toISOString());
  await mainWindow("place");
  const placed = await mainWindow("bounds");
  await mainWindow("close");
  const question = await until(async () => (await program.evaluate(() => globalThis.asked.length)) === 1, 5000);
  await new Promise((r) => setTimeout(r, 700));
  check("asks before closing during a task, and stays open on a no", question && (await program.evaluate(() => globalThis.asked[0])).includes("Drafting for Acme (2 of 5)") && (await shown()).length === 2);
  db.prepare("update runs set status = 'done', finished_at = queued_at where id = ?").run(task.lastInsertRowid);
  db.close();
  const gone = new Promise((r) => program.once("close", () => r(true)));
  await mainWindow("close").catch(() => {});
  check("closes at once when nothing runs, the extra window too", await Promise.race([gone, new Promise((r) => setTimeout(() => r(false), 10_000))]));

  program = await launch("profile2", { JOB_HUNT_HOME: home2 });
  await program.firstWindow();
  const back = await mainWindow("bounds");
  check("opens again where it was left", ["x", "y", "width", "height"].every((k) => Math.abs(back[k] - placed[k]) <= 2) || (console.log(placed, back), false));
  await program.close();
} catch (err) {
  check(err.message, false);
  for (const log of [home, path.join(temp, "second", "workspace")].map((h) => path.join(h, "data", "desktop.log"))) if (existsSync(log)) console.log(`${log}\n${readFileSync(log, "utf8").slice(-3000)}`);
  await program.close().catch(() => {});
}
for (let i = 0; i < 40; i++) {
  try {
    rmSync(temp, { recursive: true, force: true });
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 500));
  }
}
process.exit(failed ? 1 : 0);
