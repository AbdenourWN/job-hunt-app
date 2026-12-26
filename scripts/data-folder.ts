/**
 * For start.sh. Prints where the data is ("home …"), and "offer …" when this copy has none yet and the desktop version
 * does. With "use", this copy uses the desktop version's data from now on.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { shareDesktopData } from "@/data/bring-in";
import { desktopHome, homeDir, MOVED_NOTE } from "@/lib/home";

async function main() {
  const theirs = desktopHome();
  if (process.argv[2] === "use") await shareDesktopData(process.cwd(), theirs);
  const home = homeDir();
  const own = existsSync(path.join(home, "data", "job-hunt.db")) || existsSync(MOVED_NOTE) || !!process.env.JOB_HUNT_HOME;
  if (!own && existsSync(path.join(theirs, "data", "job-hunt.db"))) console.log(`offer ${theirs}`);
  console.log(`home ${home}`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
