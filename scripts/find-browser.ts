/**
 * For start.sh: the Chromium browsers on this computer and your default one, one line each as
 * "found <name>", "default <name>" or "default-other <name>". Reads nothing of yours but where programs are.
 */
import { BROWSER_NAMES, defaultBrowser, findBrowsers } from "../src/apply/browsers";

function main() {
  for (const b of findBrowsers()) console.log(`found ${b.name}`);
  const d = defaultBrowser();
  if (d.kind === "chromium") console.log(`default ${BROWSER_NAMES[d.id]}`);
  else if (d.kind === "other") console.log(`default-other ${d.name}`);
}
main();
