/**
 * Runs the free checks again on the jobs they judged (npm run jobs:recheck), after the rules change.
 * Those jobs go back to "new" with their posting text kept, and a check run is queued; the worker must
 * be running (npm run dev). Jobs already scored, and jobs dropped by the fit check or by you, stay as
 * they are. Jobs that pass will be scored again by the fit check, which uses some Claude usage.
 */
import { eq, inArray, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { jobs } from "@/db/schema";

const db = getDb();
const moved = db
  .update(jobs)
  .set({ stage: "new", checks: [], dropReason: null, droppedBy: null, checkedAt: null })
  .where(or(eq(jobs.stage, "checked"), inArray(jobs.droppedBy, ["check"])))
  .run().changes;
const id = queueRun(db, "check");
console.log(`${moved} jobs go through the checks again (run ${id}). When it ends: npm run jobs:report`);
