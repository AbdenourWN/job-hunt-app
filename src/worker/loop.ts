import type { AppDb } from "@/db/client";
import { localDay, notify } from "@/db/notifications";
import { finishRun, setProgress, stopWanted, takeNextRun, waitRun, type Run } from "@/db/runs";
import { clock, RUN_NAMES } from "@/lib/format";
import { Closed } from "@/lib/closed";
import { MustWait } from "@/lib/must-wait";

/** What a handler gets for the run it is doing. */
export interface RunContext {
  db: AppDb;
  run: Run;
  /** Saves how far the run is; the screen shows it. */
  progress(done: number, total: number | null, label: string): void;
  /** True once Stop was pressed: finish the item you are on, then return. */
  stopWanted(): boolean;
}

/**
 * Does one kind of run and returns its summary line. Throwing ends the run as failed with the
 * message, Closed too (its feature lacks some setup), except MustWait, which puts it back in the queue until your Claude limit or the cap allows.
 */
export type Handler = (ctx: RunContext) => Promise<string>;

/** Takes the next queued run, if there is one, and does it. True when it did one. */
export async function tick(db: AppDb, handlers: Record<string, Handler>): Promise<boolean> {
  const run = takeNextRun(db);
  if (!run) return false;
  const handler = handlers[run.kind];
  if (!handler) {
    finishRun(db, run.id, "failed", `The worker has no "${run.kind}" runs.`);
    return true;
  }
  try {
    const summary = await handler({
      db,
      run,
      progress: (done, total, label) => setProgress(db, run.id, { done, total, label }),
      stopWanted: () => stopWanted(db, run.id),
    });
    finishRun(db, run.id, stopWanted(db, run.id) ? "stopped" : "done", summary);
  } catch (err) {
    if (err instanceof Closed) {
      // An automatic task would say it every time it is due: once a day is enough.
      notify(db, { kind: "problem", title: `${nameOf(run)} needs some setup`, body: err.message, href: `/setup?step=${err.step}`, key: `closed:${run.kind}:${localDay()}` });
      finishRun(db, run.id, "failed", `Closed until it's set up. ${err.message}`);
    } else if (!(err instanceof MustWait)) {
      const message = err instanceof Error ? err.message : String(err);
      notifyFailed(db, run, message);
      finishRun(db, run.id, "failed", message);
    } else if (stopWanted(db, run.id)) finishRun(db, run.id, "stopped", "Stopped");
    else {
      notify(db, { kind: "problem", title: err.message, body: `${nameOf(run)} carries on at ${clock(err.until.toISOString())}.`, href: "/activity", key: `wait:${run.id}:${localDay()}` });
      waitRun(db, run.id, err.until, err.message);
    }
  }
  return true;
}

const nameOf = (run: Run) => RUN_NAMES[run.kind] ?? run.kind;

/** Where to act on a failed run: its job when it had one, or else where the kind of run is set up. */
function failedAt(run: Run): string {
  const { draftId, jobIds, jobId, country } = run.params as { draftId?: number; jobIds?: number[]; jobId?: number; country?: string };
  if ((run.kind === "companies" || run.kind === "register") && country) return `/companies?country=${country}`;
  if (["companies", "research"].includes(run.kind)) return "/companies";
  if (run.kind === "company-message") return `/companies/${(run.params as { companyId?: number }).companyId}#people`;
  if (run.kind === "people") {
    const ids = (run.params as { companyIds?: number[] }).companyIds ?? [];
    return ids.length === 1 ? `/companies/${ids[0]}#people` : "/companies";
  }
  if (run.kind === "opinions") {
    const ids = (run.params as { companyIds?: number[] }).companyIds ?? [];
    return ids.length === 1 ? `/companies/${ids[0]}#opinions` : "/companies";
  }
  if (["fill", "fix", "revise"].includes(run.kind) && draftId) return `/review/${draftId}`;
  if (run.kind === "draft" && jobIds?.length === 1) return `/jobs/${jobIds[0]}`;
  if (["contact", "email-find", "email-read", "message"].includes(run.kind) && jobId) return `/jobs/${jobId}#contacts`;
  return { mail: "/settings?tab=gmail", add: "/add", resume: "/settings?tab=profile", backup: "/settings?tab=data" }[run.kind] ?? "/activity";
}

function notifyFailed(db: AppDb, run: Run, message: string) {
  // These run by themselves, so one that fails (you're offline, the backup disk isn't plugged in) would repeat: once a day says it.
  const once = ["mail", "backup"].includes(run.kind) ? { key: `failed:${run.kind}:${localDay()}` } : {};
  notify(db, { kind: "problem", title: `${nameOf(run)} failed`, body: message.slice(0, 300), href: failedAt(run), ...once });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs forever: queues what is `due`, does every queued run in order, then looks again every 2 s. */
export async function loop(db: AppDb, handlers: Record<string, Handler>, due: () => void = () => undefined, intervalMs = 2000): Promise<never> {
  for (;;) {
    try {
      due();
      while (await tick(db, handlers));
    } catch (err) {
      // Only the database itself can fail here (a handler's errors end its run); try again next time.
      console.error("[worker]", err);
    }
    await sleep(intervalMs);
  }
}
