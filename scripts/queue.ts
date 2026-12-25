/**
 * Asks the worker for a run from the terminal and shows its progress until it ends, until the screens
 * have buttons: npm run queue -- collect. Job numbers after "draft" draft those jobs
 * (npm run queue -- draft 12 40). The worker must be running (npm run dev).
 */
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { runs } from "@/db/schema";

const kind = process.argv[2];
if (!kind) {
  console.error("Say which run: npm run queue -- collect");
  process.exit(1);
}

const jobIds = process.argv.slice(3).map(Number).filter(Number.isInteger);

const db = getDb();
const id = queueRun(db, kind, jobIds.length ? { jobIds } : {});
console.log(`Queued run ${id} (${kind}).`);

let last = "";
const started = Date.now();
const timer = setInterval(() => {
  const run = db.select().from(runs).where(eq(runs.id, id)).get()!;
  const p = run.progress;
  const line = `${run.status}${p ? `: ${p.done}${p.total !== null ? ` of ${p.total}` : ""}, ${p.label}` : ""}`;
  if (line !== last) console.log(line);
  last = line;
  if (run.status === "queued" && !p && Date.now() - started > 10_000 && Date.now() - started < 12_000) {
    console.log("Still waiting: is the worker running (npm run dev)?");
  }
  if (["done", "failed", "stopped"].includes(run.status)) {
    console.log(run.summary ?? run.error ?? "");
    clearInterval(timer);
  }
}, 1000);
