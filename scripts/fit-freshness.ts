/**
 * Fits the open-odds model (src/freshness/model.ts) to your own jobs (npm run freshness:fit). It asks freehire's
 * public API, free, about every freehire job in the app (two a second) and saves the answers to
 * data/freshness-statuses.json; `--from <file>` reuses a saved file instead. It keeps the postings freehire looks at
 * again (closed, or seen live after the app found them: some sources it reads once, and those always look open) and
 * measures three things:
 * - S(a, reposted), the share still open at age a: logistic regression on ln(1 + a) and "reposted more than once";
 * - LAG_LEFT: how often freehire hasn't yet marked a closed posting closed, u days after it last saw it live;
 * - QUIET: how often an open posting goes u days or more without freehire seeing it live.
 * It prints them to put in model.ts, and how well they fit. Nothing is written to the database.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { jobs } from "@/db/schema";
import { UNSEEN_STEPS } from "@/freshness/model";

interface Row {
  id: number;
  posted_at: string | null;
  first_seen_at: string;
  status: number;
  closed_at: string | null;
  fh_last_seen: string | null;
  reality: { class?: string; repost_count?: number; fake_freshness?: boolean } | null;
  ghost: { criteria?: string[] } | null;
  checked_at?: string;
}

const UA = "job-hunt-app (a personal job search)";
const DAY = 86_400_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(): Promise<Row[]> {
  const db = getDb();
  const list = db.select({ id: jobs.id, slug: jobs.sourceId, postedAt: jobs.postedAt, firstSeenAt: jobs.firstSeenAt }).from(jobs).where(eq(jobs.source, "freehire")).all();
  const rows: Row[] = [];
  for (const [i, j] of list.entries()) {
    const res = await fetch(`https://freehire.me/api/v1/jobs/${encodeURIComponent(j.slug)}`, { headers: { Accept: "application/json", "User-Agent": UA } });
    if (res.status === 429) {
      await sleep(60_000);
      continue;
    }
    const body = res.ok ? ((await res.json()) as { data?: Record<string, unknown> }) : null;
    const d = (body?.data ?? body ?? {}) as Record<string, unknown>;
    rows.push({
      id: j.id,
      posted_at: j.postedAt,
      first_seen_at: j.firstSeenAt,
      status: res.status,
      closed_at: (d.closed_at as string) ?? null,
      fh_last_seen: (d.last_seen_at as string) ?? null,
      reality: (d.reality as Row["reality"]) ?? null,
      ghost: (d.ghost as Row["ghost"]) ?? null,
      checked_at: new Date().toISOString(),
    });
    if (i % 100 === 0) console.log(`${i} / ${list.length}`);
    await sleep(500);
  }
  writeFileSync("data/freshness-statuses.json", JSON.stringify(rows));
  return rows;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Logistic regression by Newton's method: P(y = 1) = σ(b·x), x starting with 1 for the intercept. */
function logistic(xs: number[][], ys: number[]): number[] {
  const k = xs[0].length;
  const b = new Array<number>(k).fill(0);
  for (let step = 0; step < 50; step++) {
    const g = new Array<number>(k).fill(0);
    const h = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    xs.forEach((x, i) => {
      const p = sigmoid(x.reduce((s, v, j) => s + v * b[j], 0));
      for (let r = 0; r < k; r++) {
        g[r] += (ys[i] - p) * x[r];
        for (let c = 0; c < k; c++) h[r][c] += p * (1 - p) * x[r] * x[c];
      }
    });
    const d = solve(h, g);
    d.forEach((v, j) => (b[j] += v));
    if (d.reduce((s, v) => s + Math.abs(v), 0) < 1e-9) break;
  }
  return b;
}

/** Solves A·x = y by Gauss-Jordan elimination (A is small and well-conditioned here). */
function solve(a: number[][], y: number[]): number[] {
  const n = y.length;
  const m = a.map((row, i) => [...row, y[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= f * m[c][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** The chance a random open posting ranks above a random closed one (1 is perfect, 0.5 is guessing). */
function auc(scores: number[], ys: number[]): number {
  const pos = scores.filter((_, i) => ys[i] === 1);
  const neg = scores.filter((_, i) => ys[i] === 0);
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/** The share of values at or above each step, smoothed (one more each way) so no step is exactly 0 or 1. */
const tail = (values: number[]) => UNSEEN_STEPS.map((u) => (u === 0 ? 1 : (values.filter((v) => v >= u).length + 1) / (values.length + 2)));
const fmt = (xs: number[]) => `[${xs.map((x) => x.toFixed(3)).join(", ")}]`;

async function main() {
  const from = process.argv.indexOf("--from");
  const file = from > 0 ? process.argv[from + 1] : null;
  const rows = file ? (JSON.parse(readFileSync(file, "utf8")) as Row[]) : await ask();
  const fileTime = file ? statSync(file).mtime.toISOString() : new Date().toISOString();
  const at = (r: Row) => Date.parse(r.checked_at ?? fileTime);

  const watched = rows.filter((r) => r.status === 200 && (r.closed_at || (r.fh_last_seen && r.fh_last_seen > r.first_seen_at)));
  const age = (r: Row) => Math.max(0, (at(r) - Date.parse(r.posted_at ?? r.first_seen_at)) / DAY);
  const reposted = (r: Row) => ((r.reality?.repost_count ?? 0) > 1 ? 1 : 0);
  const xs = watched.map((r) => [1, Math.log1p(age(r)), reposted(r)]);
  const ys: number[] = watched.map((r) => (r.closed_at ? 0 : 1));
  const [b0, b1, b2] = logistic(xs, ys);
  const p = (r: Row) => sigmoid(b0 + b1 * Math.log1p(age(r)) + b2 * reposted(r));

  // How long after its last sighting freehire marked each closed posting closed, and how long each open one has gone unseen.
  const lags = watched.filter((r) => r.closed_at && r.fh_last_seen).map((r) => (Date.parse(r.closed_at!) - Date.parse(r.fh_last_seen!)) / DAY);
  const quiet = watched.filter((r) => !r.closed_at).map((r) => (at(r) - Date.parse(r.fh_last_seen!)) / DAY);

  console.log(`\n${rows.length} postings asked; ${watched.length} that freehire looks at again (${ys.filter((y) => !y).length} closed). The others were left out.`);
  console.log(`\nB0 = ${b0.toFixed(4)}\nB1 = ${b1.toFixed(4)}\nB_REPOSTED = ${b2.toFixed(4)}\nLAG_LEFT = ${fmt(tail(lags))}\nQUIET = ${fmt(tail(quiet))}\nFITTED_ON = ${watched.length}`);
  const loss = -watched.reduce((s, r, i) => s + Math.log(ys[i] ? p(r) : 1 - p(r)), 0) / watched.length;
  const m = ys.reduce((a, b) => a + b, 0) / ys.length;
  const guess = -(m * Math.log(m) + (1 - m) * Math.log(1 - m));
  console.log(`\nLog loss ${loss.toFixed(3)} (guessing the overall share: ${guess.toFixed(3)}); AUC ${auc(watched.map(p), ys).toFixed(3)}`);

  console.log("\nStill open, by age: what was seen, and what the model says");
  for (const [lo, hi] of [[0, 7], [7, 14], [14, 21], [21, 30], [30, 45], [45, 365]]) {
    const band = watched.filter((r) => age(r) >= lo && age(r) < hi);
    if (!band.length) continue;
    const seen = band.filter((r) => !r.closed_at).length / band.length;
    const said = band.reduce((s, r) => s + p(r), 0) / band.length;
    console.log(`  ${String(lo).padStart(2)}-${hi === 365 ? "  " : String(hi).padEnd(2)} days  n=${String(band.length).padStart(4)}  seen ${(seen * 100).toFixed(0).padStart(3)}%  model ${(said * 100).toFixed(0).padStart(3)}%`);
  }

  console.log("\nfreehire's other signals: closed share with and without each");
  const share = (list: Row[]) => (list.length ? `${((list.filter((r) => r.closed_at).length / list.length) * 100).toFixed(0)}% of ${list.length}` : "none");
  const signals: [string, (r: Row) => boolean][] = [
    ["reposted more than once", (r) => reposted(r) === 1],
    ["refreshed date", (r) => !!r.reality?.fake_freshness],
    ["likely evergreen", (r) => r.reality?.class === "likely-evergreen"],
    ["ghost-job criteria", (r) => !!r.ghost?.criteria?.length],
  ];
  for (const [name, test] of signals) console.log(`  ${name}: with ${share(watched.filter(test))}, without ${share(watched.filter((r) => !test(r)))}`);
}

void main();
