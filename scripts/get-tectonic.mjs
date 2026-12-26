/**
 * Downloads Tectonic, the program that makes the PDFs, into tools/ from its official GitHub release, and keeps it only
 * if its fingerprint is the one written here: npm run get-tectonic
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const VERSION = "0.17.0";
const FILES = {
  "win32-x64": ["x86_64-pc-windows-msvc.zip", "f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f"],
  "linux-x64": ["x86_64-unknown-linux-musl.tar.gz", "8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7"],
  "linux-arm64": ["aarch64-unknown-linux-musl.tar.gz", "b10954a95404f3ab2328d2fa59a5ebab8e657f893fab096f98be8db7c0c979b8"],
};

const win = process.platform === "win32";
const tools = path.join(import.meta.dirname, "..", "tools");
const name = win ? "tectonic.exe" : "tectonic";
const target = path.join(tools, name);
if (existsSync(target)) {
  console.log("Tectonic is already here.");
  process.exit(0);
}
const file = FILES[`${process.platform}-${process.arch}`];
if (!file) {
  console.error(`There's no Tectonic ${VERSION} for this computer (${process.platform} ${process.arch}).`);
  process.exit(1);
}

const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/tectonic-${VERSION}-${file[0]}`;
const temp = mkdtempSync(path.join(os.tmpdir(), "job-hunt-tectonic-"));
try {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(bytes).digest("hex");
  if (got !== file[1]) throw new Error("the file isn't the one expected, so it wasn't kept");
  const packed = path.join(temp, win ? "tectonic.zip" : "tectonic.tar.gz");
  writeFileSync(packed, bytes);
  // Windows' own tar opens zips; the one in Git Bash doesn't.
  execFileSync(win ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar", ["-xf", packed, "-C", temp]);
  mkdirSync(tools, { recursive: true });
  copyFileSync(path.join(temp, name), target);
  if (!win) chmodSync(target, 0o755);
  console.log(`Tectonic ${VERSION} is in tools/.`);
} catch (err) {
  console.error(`Tectonic couldn't be downloaded: ${err.message}.`);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
