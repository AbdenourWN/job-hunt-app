/**
 * What the collects and checks found (npm run jobs:report): jobs per stage, why jobs were dropped, the
 * flags, and samples with the words that triggered each check, to spot a rule that drops wrongly.
 */
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { stageCounts } from "@/db/jobs";
import { claudeCalls, drafts, jobs } from "@/db/schema";

const db = getDb();
const all = db.select().from(jobs).orderBy(desc(jobs.id)).all();
const count = (labels: string[]) => {
  const map = new Map<string, number>();
  for (const l of labels) map.set(l, (map.get(l) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
};

console.log("Jobs per stage:", stageCounts(db));
console.log("By source:", Object.fromEntries(count(all.map((j) => j.source))));
console.log("Found on both sites:", all.filter((j) => j.alsoAt.length > 0).length);

console.log("\nDropped, by reason:");
for (const [label, n] of count(all.filter((j) => j.stage === "dropped").map((j) => j.dropReason ?? "?"))) console.log(`  ${n}  ${label}`);

console.log("\nFlags on jobs still in:");
for (const [label, n] of count(all.filter((j) => j.stage !== "dropped").flatMap((j) => j.checks.filter((c) => c.effect === "flag").map((c) => c.label)))) {
  console.log(`  ${n}  ${label}`);
}

const best = all.filter((j) => j.stage === "scored" && j.fit).sort((a, b) => b.fit!.score - a.fit!.score);
if (best.length) {
  console.log(`\nBest scored (${best.length} scored in all):`);
  for (const j of best.slice(0, 15)) {
    const f = j.fit!;
    console.log(`  ${String(f.score).padStart(3)}  ${j.title} at ${j.company} (${j.location ?? "?"}): ${f.reasons.join("; ")}${f.gaps.length ? ` | gaps: ${f.gaps.join("; ")}` : ""}`);
  }
}

const made = db.select().from(drafts).orderBy(desc(drafts.id)).limit(10).all();
if (made.length) {
  const calls = db.select().from(claudeCalls).where(eq(claudeCalls.purpose, "draft")).all();
  const cost = calls.reduce((s, c) => s + c.costUsd, 0);
  console.log(`\nDrafts (${calls.length} requests, $${cost.toFixed(3)} at API prices, $${(cost / Math.max(calls.length, 1)).toFixed(3)} each):`);
  for (const d of made) {
    const job = all.find((j) => j.id === d.jobId)!;
    console.log(`  #${job.id} ${job.fit?.score ?? "-"}  ${job.title} at ${job.company}: data/drafts/${d.folder ?? "(no PDFs)"}`);
    for (const f of d.flags) console.log(`      [${f.check}] ${f.label}${f.evidence ? `: ${f.evidence}` : ""}`);
  }
}

const perReason = Number(process.argv[2] ?? 3);
console.log(`\nSamples (up to ${perReason} per reason):`);
const seen = new Map<string, number>();
for (const j of db.select().from(jobs).where(eq(jobs.stage, "dropped")).all()) {
  const drop = j.checks.find((c) => c.effect === "drop");
  if (!drop) continue; // dropped by the fit check or as a duplicate: the reason says it all
  if (drop.rule === "senior" || drop.rule === "internship") continue; // the title says it all
  const n = seen.get(drop.label) ?? 0;
  if (n >= perReason) continue;
  seen.set(drop.label, n + 1);
  console.log(`\n[${drop.label}] ${j.title} at ${j.company} (${j.location ?? "?"})\n  ${drop.evidence ?? ""}\n  ${j.url}`);
}
