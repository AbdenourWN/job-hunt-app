/**
 * Builds two installers of a twin, "Job Hunt Test", to test installing and updating without touching a real installation:
 * this version in dist-test/, and the next one, which it can update itself to, in dist-test/next/. The twin looks for new
 * versions on this computer only (test-installer.mjs answers it).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const { build, Platform } = require("electron-builder");
const usual = require("js-yaml").load(readFileSync(path.join(here, "electron-builder.yml"), "utf8"));
const { version } = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8"));

// Under its own name inside too, so opening it by hand would never show it your data.
const itself = { name: "job-hunt-desktop-test", productName: "Job Hunt Test" };
// Given as a file: electron-builder mixes anything else with electron-builder.yml.
const twin = (more) => {
  const config = { ...usual, appId: "io.github.abdenourwn.job-hunt-test", productName: "Job Hunt Test", publish: { provider: "generic", url: "http://127.0.0.1:47999" }, ...more };
  mkdirSync(path.join(here, "out"), { recursive: true });
  writeFileSync(path.join(here, "out", "twin.json"), JSON.stringify(config));
  return build({ projectDir: here, targets: Platform.WINDOWS.createTarget("nsis"), publish: "never", config: "out/twin.json" });
};

rmSync(path.join(here, "dist-test"), { recursive: true, force: true });
await twin({ directories: { output: "dist-test" }, extraMetadata: itself });
await twin({ directories: { output: "dist-test/next" }, extraMetadata: { ...itself, version: version.replace(/\d+$/, (n) => Number(n) + 1) } });
