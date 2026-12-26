/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads its first file this way */
/**
 * The desktop program: opens a window, starts the app's two programs (the screens and the worker) inside it, and stops
 * them when the window closes. Your data goes in this program's own folder for your account, apart from the program
 * itself, so an update never touches it.
 */
const { app, BrowserWindow, dialog, Menu, screen, session, shell, utilityProcess } = require("electron");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { updates } = require("./update.cjs");

const FIRST_PORT = 47820;
const HIDDEN = process.env.JOB_HUNT_HIDDEN === "1"; // for the tests: no window on the screen
const APP_DIR = app.isPackaged ? path.join(process.resourcesPath, "app") : path.join(__dirname, "out", "app");
const HOME = process.env.JOB_HUNT_HOME ?? path.join(app.getPath("userData"), "workspace");
const LOG = path.join(HOME, "data", "desktop.log");
// What this program remembers about itself, outside the data both versions share.
const MEMORY = path.join(app.getPath("userData"), "desktop.json");

let origin = "";
let quitting = false;
let restarting = false;
let window = null;
let beside = null; // the one extra window, for PDFs
let closing = false; // you said yes, or nothing was running
const children = new Set();

function memory() {
  try {
    return JSON.parse(fs.readFileSync(MEMORY, "utf8"));
  } catch {
    return {};
  }
}
const remember = (more) => fs.writeFileSync(MEMORY, JSON.stringify({ ...memory(), ...more }, null, 2));

function log(line) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
}

/** The first free port from FIRST_PORT on: nearly always the same one, because the screens' small memories belong to an address. */
function freePort(port = FIRST_PORT) {
  return new Promise((resolve, reject) => {
    if (port > FIRST_PORT + 50) return reject(new Error("no free port on this computer"));
    const server = net.createServer();
    server.once("error", () => resolve(freePort(port + 1)));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(port)));
  });
}

/** Starts one of the app's programs; what it prints goes to the log. */
function start(name, file, env, args = []) {
  const child = utilityProcess.fork(path.join(APP_DIR, file), args, { cwd: APP_DIR, env, stdio: "pipe", serviceName: `Job Hunt ${name}` });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => String(chunk).trimEnd().split("\n").forEach((line) => log(`[${name}] ${line}`)));
  child.once("exit", () => children.delete(child));
  return child;
}
const ended = (child) => new Promise((resolve) => child.once("exit", resolve));

/** Runs one of the short programs to its end and returns its exit code and what it printed. */
async function toTheEnd(name, file, args) {
  const child = start(name, file, environment(), args);
  let said = "";
  const heard = [child.stdout, child.stderr].map((stream) => {
    stream.on("data", (chunk) => (said += chunk));
    return new Promise((resolve) => stream.once("end", resolve).once("close", resolve));
  });
  const code = await ended(child);
  // Its last line can arrive just after its end.
  await Promise.race([Promise.all(heard), new Promise((resolve) => setTimeout(resolve, 3000))]);
  return { code, said };
}

/** Asks bring-in.cjs something; its answer is one line of JSON, with `why` when it can't. */
async function bringer(...args) {
  const { said } = await toTheEnd("bring in", "bring-in.cjs", args);
  const line = said.trim().split("\n").findLast((l) => l.startsWith("{"));
  return line ? JSON.parse(line) : { why: "It stopped without saying why." };
}

async function answers(url) {
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
    if (ok) return;
    if (quitting) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("the screens didn't answer within a minute");
}

/** Links to other sites, and only those, open in the browser you use every day. */
function openOutside(url) {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}
const isOurs = (url) => URL.canParse(url) && new URL(url).origin === origin;

function guard(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) openBeside(url);
    else openOutside(url);
    return { action: "deny" };
  });
  const stay = (event) => {
    if (isOurs(event.url)) {
      // The buttons in Settings, Your data and Updates. A page can only ask: every yes is given in this program's own dialogs.
      const asks = { "/desktop/bring-in": () => bringIn().catch(fail), "/desktop/check-updates": () => news.check(true).catch((err) => log(`[update] ${err.message}`)) }[new URL(event.url).pathname];
      if (asks) {
        event.preventDefault();
        void asks();
      }
      return;
    }
    event.preventDefault();
    openOutside(event.url);
  };
  contents.on("will-navigate", stay);
  // The Gmail sign-in is a redirect to Google, which only accepts a real browser.
  contents.on("will-redirect", stay);
}

// The screens are ordinary web pages: they get none of Electron's powers.
const SAFE = { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, plugins: true };

// Windows takes the icon from the program itself; elsewhere a window needs to be given it.
const ICON = process.platform === "win32" ? {} : { icon: path.join(__dirname, "icon", "linux", "512x512.png") };

function logo() {
  try {
    return fs.readFileSync(path.join(APP_DIR, "public", "logo.svg"), "utf8").replace("<svg ", '<svg width="96" height="96" aria-hidden="true" ');
  } catch {
    return "";
  }
}

const loading = (text) => `data:text/html;charset=utf-8,${encodeURIComponent(
  `<!doctype html><title>Job Hunt</title><style>body{margin:0;height:100vh;display:grid;place-content:center;gap:14px;justify-items:center;background:#0b0f1a;color:#e6e9f2;font:500 17px system-ui}i{width:34px;height:34px;border-radius:50%;border:3px solid #ffffff22;border-top-color:#8b9cff;animation:t 1s linear infinite}@keyframes t{to{transform:rotate(1turn)}}@media(prefers-reduced-motion:reduce){i{animation:none}}svg{margin-bottom:10px;filter:drop-shadow(0 0 26px #7c3aed99)}</style>${logo()}<i></i>${text}`,
)}`;

/** Where a window was left, or its usual size when it never was or that screen is gone. */
function placeOf(name, usual) {
  const at = memory()[name];
  if (!at || ![at.x, at.y, at.width, at.height].every(Number.isFinite)) return usual;
  // Its title bar must be on a screen, or you couldn't move it.
  const seen = screen.getAllDisplays().some(({ workArea: s }) => at.x + at.width > s.x + 100 && at.x < s.x + s.width - 100 && at.y >= s.y - 10 && at.y < s.y + s.height - 50);
  return seen ? { x: at.x, y: at.y, width: at.width, height: at.height } : usual;
}

/** Opens a window that remembers its place and size under this name. */
function windowNamed(name, usual) {
  const made = new BrowserWindow({ ...placeOf(name, usual), minWidth: 420, minHeight: 560, show: !HIDDEN, autoHideMenuBar: true, backgroundColor: "#0b0f1a", title: "Job Hunt", ...ICON, webPreferences: SAFE });
  if (memory()[name]?.maximized && !HIDDEN) made.maximize();
  let soon;
  const keep = () => {
    clearTimeout(soon);
    if (!made.isDestroyed()) remember({ [name]: { ...made.getNormalBounds(), maximized: made.isMaximized() } });
  };
  for (const change of ["resize", "move", "maximize", "unmaximize"]) {
    made.on(change, () => {
      clearTimeout(soon);
      soon = setTimeout(keep, 500);
    });
  }
  made.on("close", keep);
  return made;
}

/** Shows one of the app's own files, a PDF, in the extra window: the same one each time. */
function openBeside(url) {
  if (!beside) {
    beside = windowNamed("beside", { width: 900, height: 1000 });
    beside.on("closed", () => (beside = null));
  } else if (!HIDDEN) {
    if (beside.isMinimized()) beside.restore();
    beside.focus();
  }
  // A link that turns into a download isn't an error.
  beside.loadURL(url).catch((err) => log(`beside: ${err.message}`));
}

/** What closing would interrupt, or null. */
async function workNow() {
  if (bringing) return { what: "Your data is being copied.", then: "If you close now, nothing is brought in. The original isn't touched." };
  const runs = await fetch(`${origin}/api/runs`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json(), () => []);
  const run = runs.find((r) => r.status === "running") ?? runs.find((r) => r.status === "queued" && !r.waitUntil);
  if (!run) return null;
  const { label, done, total } = run.progress ?? {};
  return { what: `${label ?? "A task is about to start"}${total > 1 ? ` (${done} of ${total})` : ""}.`, then: "If you close now, it stops, and carries on the next time you open Job Hunt." };
}

let asking = false;

/** Closes the window, after asking when something is running. */
async function askToClose() {
  if (asking) return;
  asking = true;
  try {
    const work = await workNow().catch(() => null);
    if (!window) return;
    if (work && (await ask({ type: "question", message: "Job Hunt is still working. Close it anyway?", detail: `${work.what}\n\n${work.then}`, buttons: ["Keep it open", "Close anyway"], defaultId: 0, cancelId: 0 })) === 0) return;
    closing = true;
    window?.close();
  } finally {
    asking = false;
  }
}

const environment = () => ({ ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", HOSTNAME: "127.0.0.1", PORT: new URL(origin || "http://127.0.0.1:0").port, JOB_HUNT_HOME: HOME, JOB_HUNT_URL: origin, JOB_HUNT_DESKTOP: "1", JOB_HUNT_VERSION: app.getVersion() });

async function run() {
  fs.mkdirSync(path.join(HOME, "data"), { recursive: true });
  fs.rmSync(LOG, { force: true });
  log(`version ${app.getVersion()}, Electron ${process.versions.electron}, Node ${process.versions.node}, ${process.platform} ${process.arch}`);

  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_, permission, allow) => allow(["clipboard-sanitized-write", "notifications"].includes(permission)));
  window = windowNamed("window", { width: 1360, height: 900 });
  window.on("close", (event) => {
    if (quitting || closing) return;
    event.preventDefault();
    void askToClose();
  });
  // Windows is shutting down or signing you out: never hold that up.
  for (const end of ["query-session-end", "session-end"]) window.on(end, () => (closing = true));
  window.on("closed", () => {
    window = null;
    beside?.close();
  });
  await window.loadURL(loading("Starting Job Hunt"));
  origin = `http://127.0.0.1:${await freePort()}`;
  await prepare();
  await firstStart();
  await open();
  news.watch();
}

/** Brings the database up to date first, alone, so the two programs never both change its tables. */
async function prepare() {
  fs.mkdirSync(path.join(HOME, "data"), { recursive: true });
  fs.mkdirSync(path.join(HOME, "private"), { recursive: true });
  const { code, said } = await toTheEnd("database", "migrate.cjs");
  if (code === 0 || quitting) return;
  const why = /^\[db\] stopped: (.+)$/m.exec(said)?.[1];
  // 3: the browser version is open. 4: a newer version used the data. Both need you, and nothing is wrong.
  if (why && (code === 3 || code === 4)) return leave(why);
  throw new Error("the database couldn't be prepared");
}

/** Says why it can't open, and closes. */
async function leave(why) {
  quitting = true;
  log(`closed: ${why}`);
  if (HIDDEN) console.error(why);
  else await dialog.showMessageBox({ type: "info", title: "Job Hunt", message: why, buttons: ["OK"] });
  app.exit(1);
  await new Promise(() => {}); // nothing after this may run while it closes
}

/** Starts the screens and the worker, and shows the first page. */
async function open() {
  restarting = false;
  for (const [name, file] of [["screens", "server.js"], ["worker", "worker.cjs"]]) {
    start(name, file, environment()).once("exit", (c) => {
      if (!quitting && !restarting) fail(new Error(`the ${name} stopped (code ${c})`));
    });
  }
  await answers(`${origin}/api/runs`);
  if (quitting || !window) return;
  await window.loadURL(origin);
  log("ready");
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ask = (options) => dialog.showMessageBox(window, { title: "Job Hunt", noLink: true, ...options }).then((r) => r.response);

/** Once, while there are no jobs here: have you used the browser version? */
async function firstStart() {
  if (quitting || memory().asked) return;
  if ((await bringer("state")).jobs === 0) {
    if (HIDDEN) {
      if (process.env.JOB_HUNT_BRING_IN) await bringIn();
    } else {
      const said = await ask({ type: "question", message: "Have you used Job Hunt in your browser before?", detail: "Your jobs, drafts and CV can be copied into this program. If you're new here, start fresh. You can also do this later, in Settings, Your data.", buttons: ["Start fresh", "Bring my data in"], defaultId: 0, cancelId: 0 });
      // A changed mind or a wrong folder: the question comes back next time.
      if (said === 1 && !(await bringIn())) return;
    }
  }
  remember({ asked: true });
}

/** Stops the screens and the worker, and waits until they are gone. */
async function stopPrograms() {
  restarting = true;
  await Promise.all([...children].map((c) => (c.kill(), ended(c))));
}

const news = updates({
  tell: (options) => (window ? ask(options) : Promise.resolve(options.cancelId ?? 0)),
  progress: (share) => window?.setProgressBar(share),
  memory,
  remember,
  log,
  workNow,
  stopAll: stopPrograms,
  wanted: () => fetch(`${origin}/api/desktop`, { signal: AbortSignal.timeout(3000) }).then(async (r) => (await r.json()).updateCheck, () => false),
  hidden: HIDDEN,
});

let bringing = false;

/** Lets you pick a folder, says what it holds, and copies it in once you agree. True when it did. */
async function bringIn() {
  if (bringing || quitting || !window) return false;
  bringing = true;
  try {
    let folder = HIDDEN ? process.env.JOB_HUNT_BRING_IN : null;
    let found = null;
    while (!found) {
      if (!HIDDEN) {
        const picked = await dialog.showOpenDialog(window, { title: "The folder of the browser version, or a backup", buttonLabel: "Use this folder", properties: ["openDirectory"] });
        if (picked.canceled) return false;
        [folder] = picked.filePaths;
      }
      const looked = await bringer("look", folder);
      if (!looked.why) found = looked;
      else if (HIDDEN) throw new Error(looked.why);
      else if ((await ask({ type: "warning", message: looked.why, buttons: ["Pick another folder", "Cancel"], defaultId: 0, cancelId: 1 })) === 1) return false;
    }
    const { jobs } = await bringer("state");
    const holds = [plural(found.jobs, "job"), plural(found.drafts, "draft"), found.hasCv ? "your CV" : "no CV"].join(", ");
    const detail = [
      `In ${found.folder}${found.lastUsed ? `, last used ${new Date(found.lastUsed).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}.`,
      "It is copied and checked. The original stays where it is.",
      ...(found.project ? ["The browser version will use this copy too, from its next start."] : []),
      ...(jobs ? [`The ${plural(jobs, "job")} here now will be set aside in a folder of their own, not deleted.`] : []),
      "You may have to sign in again to some job sites when a form is filled.",
    ].join("\n\n");
    if (!HIDDEN && (await ask({ type: "question", message: `Found ${holds}. Copy it in?`, detail, buttons: ["Copy it in", "Cancel"], defaultId: 0, cancelId: 1 })) === 1) return false;

    const wasOpen = children.size > 0;
    await stopPrograms();
    if (quitting || !window) return false;
    await window.loadURL(loading("Copying your data"));
    const done = await bringer("bring", folder);
    if (done.why) log(`not brought in: ${done.why}`);
    else log(`brought in from ${folder}${done.aside ? `; what was here is in ${done.aside}` : ""}`);
    await prepare();
    if (HIDDEN && done.why) throw new Error(done.why);
    if (!HIDDEN) await ask(done.why ? { type: "warning", message: "Your data wasn't copied in.", detail: done.why } : { type: "info", message: `Done: ${holds} copied in.`, detail: `The original is still in ${found.folder}.` });
    if (wasOpen) await open();
    return !done.why;
  } finally {
    bringing = false;
  }
}

function fail(err) {
  if (quitting) return;
  log(`failed: ${err.message}`);
  if (HIDDEN) console.error(`failed: ${err.message}`);
  else dialog.showErrorBox("Job Hunt couldn't go on", `${err.message}.\n\nThe details are in:\n${LOG}`);
  app.exit(1);
}

// The appId of electron-builder.yml, which its shortcuts carry too: Windows then shows their icon and name on the taskbar and pop-ups.
if (process.platform === "win32" && app.isPackaged) app.setAppUserModelId("io.github.abdenourwn.job-hunt");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("web-contents-created", (_, contents) => guard(contents));
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => (quitting = true));
  app.on("will-quit", () => children.forEach((c) => c.kill()));
  app.whenReady().then(run).catch(fail);
}
