/**
 * Part of test-installer.mjs: the installed twin updates itself to the next version, which this serves the way GitHub
 * does, parts of files included. Its dialogs are answered here; no window opens.
 */
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const { _electron } = createRequire(path.join(import.meta.dirname, "..", "package.json"))("playwright-core");

/** Serves the files of these folders on the port the twin looks at. */
async function serve(folders) {
  const seen = { damaged: false, sent: 0, asked: [] };
  const server = http.createServer((req, res) => {
    const name = path.basename(new URL(req.url, "http://localhost").pathname);
    seen.asked.push({ name, headers: req.headers });
    const file = folders.map((f) => path.join(f, name)).find((f) => existsSync(f));
    if (!file) return void res.writeHead(404).end();
    const size = statSync(file).size;
    const read = (from, to) => {
      const bytes = Buffer.alloc(to - from + 1);
      const fd = openSync(file, "r");
      readSync(fd, bytes, 0, bytes.length, from);
      closeSync(fd);
      if (seen.damaged && name.endsWith(".exe")) bytes[bytes.length >> 1] ^= 0xff;
      if (name.endsWith(".exe")) seen.sent += bytes.length;
      return bytes;
    };
    const parts = /^bytes=(.+)$/.exec(req.headers.range ?? "")?.[1].split(",").map((p) => p.trim().split("-").map(Number));
    if (!parts) return void res.writeHead(200, { "Content-Length": size }).end(read(0, size - 1));
    const range = ([from, to]) => `bytes ${from}-${to}/${size}`;
    if (parts.length === 1) return void res.writeHead(206, { "Content-Range": range(parts[0]) }).end(read(...parts[0]));
    const body = parts.map((p) => Buffer.concat([Buffer.from(`\r\n--part\r\nContent-Type: application/octet-stream\r\nContent-Range: ${range(p)}\r\n\r\n`), read(...p)]));
    res.writeHead(206, { "Content-Type": "multipart/byteranges; boundary=part" }).end(Buffer.concat([...body, Buffer.from("\r\n--part--\r\n")]));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(47999, "127.0.0.1", resolve));
  return { seen, stop: () => (server.closeAllConnections(), server.close()) };
}

export async function testUpdate({ program, setup, check, version, settled, untouched, reinstall }) {
  const folder = path.join(path.dirname(setup), "next");
  const next = /^version: (.+)$/m.exec(readFileSync(path.join(folder, "latest.yml"), "utf8"))[1];
  const now = version();
  const temp = mkdtempSync(path.join(os.tmpdir(), "job-hunt-update-"));
  const { seen, stop } = await serve([folder, path.dirname(setup)]);
  const env = { ...process.env, JOB_HUNT_HOME: path.join(temp, "home"), JOB_HUNT_HIDDEN: "1" };
  for (const own of ["JOB_HUNT_DB", "JOB_HUNT_PRIVATE", "JOB_HUNT_DRAFTS", "JOB_HUNT_GOOGLE_OAUTH"]) delete env[own];
  const until = async (ok, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) if (await ok()) return true;
    return false;
  };

  /** Opens it, looks for a new version and answers each question by its button. Gives what was asked. */
  async function open(answers) {
    const it = await _electron.launch({ executablePath: program, args: [`--user-data-dir=${path.join(temp, "profile")}`], env, timeout: 60_000 });
    const page = await it.firstWindow();
    await page.waitForURL(/127\.0\.0\.1:\d+\/setup/, { timeout: 90_000 });
    await it.evaluate(({ dialog }, buttons) => {
      globalThis.asked = [];
      dialog.showMessageBox = async (...all) => {
        const { message, detail, buttons: shown } = all.at(-1);
        const response = Math.max(0, shown.indexOf(buttons[globalThis.asked.length]));
        globalThis.asked.push({ message, detail, button: shown[response] });
        return { response };
      };
    }, answers);
    // 0 when it closed by itself, 1 when the installer had to force it.
    const closed = new Promise((r) => it.process().once("exit", r));
    await page.evaluate((to) => void window.location.assign(to), "/desktop/check-updates");
    let asked = [];
    await until(async () => (asked = await it.evaluate(() => globalThis.asked).catch(() => asked)).length >= answers.length, 90_000);
    return { it, asked, closed };
  }
  const updated = () => until(() => version() === next && settled(), 90_000);

  try {
    let { it, asked } = await open(["Later"]);
    check(`finds the next version and asks first: "${asked[0]?.message}"`, asked[0]?.message.includes(next) && asked[0].button === "Later");
    await it.close();
    check("Later downloads nothing", seen.sent === 0 && version() === now);
    check("tells the download page nothing about who asks", seen.asked.every((a) => !a.headers.cookie && /^[0-]*$/.test(a.headers["x-user-staging-id"] ?? "")));

    seen.damaged = true;
    ({ it, asked } = await open(["Download", "OK"]));
    await it.close();
    await new Promise((r) => setTimeout(r, 3000));
    check("refuses a damaged download, and stays as it was", asked[1]?.message.includes("wasn't downloaded") && version() === now);
    seen.damaged = false;

    seen.sent = 0;
    ({ it, asked } = await open(["Download", "When I close Job Hunt"]));
    check(`downloads it after a yes, ${Math.round(seen.sent / 1e6)} of ${Math.round(statSync(path.join(folder, `Job-Hunt-Setup-${next}.exe`)).size / 1e6)} MB because the rest is already here`, asked[1]?.message === `Job Hunt ${next} is ready.`);
    check("and doesn't install it while it is open", version() === now);
    await it.close();
    check("installs it when it closes", await updated());
    check("UPDATING ITSELF LEFT THE OTHER FILES ALONE", untouched());

    ({ it, asked } = await open(["OK"]));
    check(`the new version works: "${asked[0]?.message}"`, asked[0]?.message === "You have the newest version.");
    await it.close();

    await reinstall();
    const { closed } = await open(["Download", "Restart now"]);
    check("closes by itself for Restart now", await Promise.race([closed.then((code) => code === 0), new Promise((r) => setTimeout(r, 20_000, false))]));
    check("and is updated", (await updated()) && untouched());
  } finally {
    stop();
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
