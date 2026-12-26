/** Gives each run of the tests one temporary folder for everything it makes, and removes it at the end. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export default function setup() {
  const folder = mkdtempSync(path.join(os.tmpdir(), "job-hunt-tests-"));
  // Where Windows, then Linux, say the temporary folder is. The tests' programs get it from here.
  Object.assign(process.env, { TEMP: folder, TMP: folder, TMPDIR: folder });
  return () => {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.warn(`Left behind: ${folder}`); // a browser the tests opened is still closing
    }
  };
}
