import { connection } from "next/server";
import { getDb } from "@/db/client";
import { liveRuns } from "@/db/runs";
import type { LiveRun } from "@/components/live-runs";

/** The runs the live strip shows. It asks every 2 seconds while work runs, every 15 when none does. */
export async function GET() {
  await connection();
  const runs: LiveRun[] = liveRuns(getDb()).map(({ id, kind, status, progress, summary, error, waitUntil }) => ({ id, kind, status, progress, summary, error, waitUntil }));
  return Response.json(runs);
}
