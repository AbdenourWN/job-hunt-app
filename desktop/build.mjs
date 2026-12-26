/**
 * Puts everything the desktop program runs into desktop/out/app: the built screens, the worker, the database's
 * migrations and the few packages they need. electron-builder then wraps that folder with Electron.
 *
 *   node desktop/build.mjs            the whole build
 *   node desktop/build.mjs --no-next  keep the last build of the screens, redo the rest
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "desktop", "out", "app");
const dist = path.join(root, ".next-desktop");
const require = createRequire(path.join(root, "package.json"));
const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild");

if (!process.argv.includes("--no-next")) {
  rmSync(dist, { recursive: true, force: true });
  // Next.js draws some pages while building, from the database: an empty one, never yours.
  const home = mkdtempSync(path.join(os.tmpdir(), "job-hunt-build-"));
  const env = { ...process.env, JOB_HUNT_HOME: home, JOB_HUNT_DESKTOP: "1", NEXT_TELEMETRY_DISABLED: "1" };
  for (const own of ["JOB_HUNT_DB", "JOB_HUNT_PRIVATE", "JOB_HUNT_DRAFTS", "JOB_HUNT_GOOGLE_OAUTH"]) delete env[own];
  const step = (...args) => spawnSync(process.execPath, args, { cwd: root, stdio: "inherit", env }).status === 0;
  const built = step(require.resolve("tsx/cli"), "src/db/migrate.ts") && step(require.resolve("next/dist/bin/next"), "build");
  rmSync(home, { recursive: true, force: true });
  if (!built) process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const copy = (from, to) => cpSync(from, path.join(out, to), { recursive: true, dereference: true });
// Only these: Next.js also puts in any project file the code might read, and that can be your own data.
for (const part of ["server.js", "package.json", "node_modules", ".next-desktop"]) copy(path.join(dist, "standalone", part), part);
copy(path.join(dist, "static"), ".next-desktop/static");
if (existsSync(path.join(root, "public"))) copy(path.join(root, "public"), "public");
copy(path.join(root, "drizzle"), "drizzle");
// What makes the PDFs (tools/README.md).
const tectonic = process.platform === "win32" ? "tectonic.exe" : "tectonic";
for (const f of [tectonic, "latex.zip", "README.md"]) {
  if (!existsSync(path.join(root, "tools", f))) throw new Error(`tools/${f} is missing: run npm run get-tectonic first.`);
  copy(path.join(root, "tools", f), `tools/${f}`);
}
// These hold programs and files of their own, so they are shipped whole instead of packed into one file.
const SHIPPED = ["better-sqlite3", "playwright-core", "@hyzyla/pdfium"];
for (const name of SHIPPED) copy(path.join(root, "node_modules", name), `node_modules/${name}`);
for (const part of ["deps", "src", "binding.gyp"]) rmSync(path.join(out, "node_modules/better-sqlite3", part), { recursive: true, force: true });
const system = `${process.platform}-${process.arch}.node`;
const prebuilds = path.join(out, "node_modules/better-sqlite3/prebuilds");
for (const f of readdirSync(prebuilds)) if (f !== system) rmSync(path.join(prebuilds, f));

// The screens reach those packages through links to this computer's folders: real copies work on any computer.
const linked = path.join(out, ".next-desktop/node_modules");
for (const e of readdirSync(linked, { recursive: true, withFileTypes: true })) {
  if (!e.isSymbolicLink()) continue;
  const link = path.join(e.parentPath, e.name);
  const as = path.relative(linked, link).replaceAll("\\", "/"); // such as @hyzyla/pdfium-1a2b3c
  const name = SHIPPED.find((s) => as.startsWith(`${s}-`));
  if (!name) throw new Error(`The build links to a package this script doesn't ship: ${as}`);
  rmSync(link, { recursive: true, force: true });
  copy(path.join(out, "node_modules", name), `.next-desktop/node_modules/${as}`);
}

await build({
  absWorkingDir: root,
  entryPoints: { worker: "src/worker/index.ts", migrate: "src/db/migrate.ts", "bring-in": "src/data/bring-in-main.ts", remove: "src/data/remove-main.ts" },
  outdir: out,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: SHIPPED,
  tsconfig: path.join(root, "tsconfig.json"),
  logLevel: "warning",
});

// Lists of the files each page was traced to: only the build needs them, and they name files on this computer.
for (const f of readdirSync(path.join(out, ".next-desktop"), { recursive: true })) if (f.endsWith(".nft.json")) rmSync(path.join(out, ".next-desktop", f));

// Next.js notes the folder it was built in, which names whoever built it. The running program doesn't use it.
const written = JSON.stringify(root).slice(1, -1);
for (const f of ["server.js", ".next-desktop/required-server-files.json"]) {
  const file = path.join(out, f);
  writeFileSync(file, readFileSync(file, "utf8").replaceAll(written, "."));
}

// Whoever builds this has their own data in the project folder. None of it may be in a program others download.
const bad = [];
let files = 0;
let size = 0;
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, e.name);
    const rel = path.relative(out, at).replaceAll("\\", "/");
    if (!rel.includes("node_modules/") && /^(data|private|publish|desktop|docs|src|\.git|\.claude)$|\.(db|db-wal|db-shm|sqlite|pdf|tex)$|(^|\/)\.env|google-oauth|(^|\/)(cv\.json|profile\.md)$/i.test(rel)) bad.push(rel);
    if (e.isSymbolicLink()) bad.push(`${rel} (a link to somewhere else)`);
    else if (e.isDirectory()) walk(at);
    else {
      files++;
      // Tectonic's own file, checked by get-tectonic.mjs, names the folder of the computer it was built on: one of GitHub's.
      const text = rel.includes("node_modules/") || rel === `tools/${tectonic}` ? "" : readFileSync(at, "latin1");
      if ([root, written, root.replaceAll("\\", "/"), os.homedir(), JSON.stringify(os.homedir()).slice(1, -1)].some((p) => text.includes(p))) bad.push(`${rel} (it names a folder of this computer)`);
      size += statSync(at).size;
    }
  }
})(out);
if (bad.length) {
  rmSync(out, { recursive: true, force: true });
  console.error(`Stopped: these must not be in the program:\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
for (const needed of ["server.js", "worker.cjs", "migrate.cjs", "bring-in.cjs", "remove.cjs", "drizzle/meta/_journal.json", ".next-desktop/BUILD_ID", `tools/${tectonic}`, "tools/latex.zip", "node_modules/@hyzyla/pdfium/dist/pdfium.wasm", `node_modules/better-sqlite3/prebuilds/${system}`]) {
  if (!existsSync(path.join(out, needed))) {
    console.error(`Stopped: ${needed} is missing from the build.`);
    process.exit(1);
  }
}
console.log(`Ready in desktop/out/app: ${files} files, ${Math.round(size / 1e6)} MB, version ${JSON.parse(readFileSync(path.join(root, "desktop/package.json"), "utf8")).version}`);
