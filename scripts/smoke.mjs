/**
 * Starts the app the way a new user does (start.cmd on Windows, start.sh elsewhere) and checks it answers:
 * npm run smoke. It uses no AI and opens no browser. Made for a fresh copy, as on GitHub: it refuses to run where
 * there is a database already, so it can never touch yours.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const PORT = 3123;
const MINUTES = 8;
const win = process.platform === "win32";
const root = path.resolve(import.meta.dirname, "..");

if (existsSync(path.join(root, "data", "job-hunt.db"))) {
  console.error("There is a database here already. Run this in a fresh copy of the repository.");
  process.exit(1);
}

let output = "";
const args = ["--no-open", "--port", String(PORT)];
const app = win
  ? spawn("cmd.exe", ["/d", "/c", ".\\start.cmd", ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
  : spawn("./start.sh", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], detached: true });
let ended = false;
app.on("exit", () => (ended = true));
for (const stream of [app.stdout, app.stderr]) {
  stream.on("data", (chunk) => {
    output += chunk;
    process.stdout.write(chunk);
  });
}

/** Asks the app for a page; `host` is the name it is asked under. */
const ask = (url, host = `127.0.0.1:${PORT}`) =>
  new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: url, headers: { host }, timeout: 20_000 }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, to: res.headers.location ?? "", body }));
      res.on("error", () => resolve(null));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const STOP = `Get-CimInstance Win32_Process | Where-Object {
  $_.CommandLine -and $_.ProcessId -ne $PID -and "$($_.ProcessId)" -ne $env:SMOKE_SELF -and ($_.Name -in 'node.exe','bash.exe','cmd.exe','esbuild.exe') -and
  ($_.CommandLine.Contains($env:SMOKE_ROOT + '\\node_modules') -or $_.CommandLine -match "(-p|--port)\\^* +$($env:SMOKE_PORT)\\b")
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;

async function stop() {
  // Git Bash breaks the chain from parent to child, so Windows can't end the whole family: this copy's programs are
  // found by its folder or its port in their command line. The values travel in the environment, never in the command.
  if (win) spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", STOP], { stdio: "ignore", env: { ...process.env, SMOKE_ROOT: root, SMOKE_PORT: String(PORT), SMOKE_SELF: String(process.pid) } });
  else {
    try {
      process.kill(-app.pid, "SIGTERM");
    } catch {
      // It has stopped by itself.
    }
  }
  for (let i = 0; i < 20 && (await ask("/api/runs")); i++) await sleep(500);
}

const failed = [];
const check = (what, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed.push(what);
};

const until = Date.now() + MINUTES * 60_000;
let ready = false;
while (!ended && Date.now() < until) {
  if ((await ask("/api/runs"))?.status === 200 && output.includes("[worker] started")) {
    ready = true;
    break;
  }
  await sleep(1000);
}

console.log("");
check("the screens answer and the worker started", ready);
if (ready) {
  const setup = await ask("/setup");
  check("the setup guide opens", setup?.status === 200 && setup.body.includes("Job Hunt"));
  const inbox = await ask("/");
  check("every other page leads to setup first", inbox?.status === 307 && inbox.to.endsWith("/setup"));
  check("a request under another name is refused", (await ask("/setup", "example.com"))?.status === 403);
  check("nothing went wrong while it started", !/unhandled|\bError: /i.test(output));
}
await stop();
check("it stops", (await ask("/api/runs")) === null);
process.exit(failed.length ? 1 : 0);
