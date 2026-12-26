/**
 * What the desktop program runs to bring data in (desktop/main.cjs), apart from its other programs:
 *   bring-in.cjs state           how many jobs the desktop version has
 *   bring-in.cjs look <folder>   what that folder holds
 *   bring-in.cjs bring <folder>  copies it in
 * It prints one line of JSON: the answer, or {"why": "…"} when it can't.
 */
import { homeDir } from "@/lib/home";
import { lastWords } from "@/lib/last-words";
import { bringIn, CantBring, countJobs, look } from "./bring-in";

const [what, folder] = process.argv.slice(2);

/** Versions from before the lock can't be seen by it: one at the usual address is asked directly. */
async function browserVersionRuns(): Promise<boolean> {
  if (process.env.JOB_HUNT_HIDDEN === "1") return false; // the tests never look at a real one
  return fetch("http://127.0.0.1:3000/api/runs", { signal: AbortSignal.timeout(2000) }).then(async (r) => r.ok && Array.isArray(await r.json()), () => false);
}

async function main() {
  const home = homeDir();
  if (what === "state") return { jobs: countJobs(home) };
  if (await browserVersionRuns()) throw new CantBring("The browser version is running. Close its black window first, then try again.");
  return what === "look" ? look(folder, home) : bringIn(folder, home);
}

main().then(
  (answer) => lastWords(JSON.stringify(answer), 0),
  (err: Error) => lastWords(JSON.stringify({ why: err instanceof CantBring ? err.message : `It didn't work: ${err.message}. Nothing was changed.` }), 0),
);
