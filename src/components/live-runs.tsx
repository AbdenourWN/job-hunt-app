"use client";

import { CheckCircle2, CircleSlash, Clock, Square, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { stopRun } from "@/app/actions";
import { Button } from "@/components/ui/button";
import type { RunProgress, RunStatus } from "@/db/schema";
import { clock, RUN_NAMES } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A run as the live strip shows it. */
export interface LiveRun {
  id: number;
  kind: string;
  status: RunStatus;
  progress: RunProgress | null;
  summary: string | null;
  error: string | null;
  waitUntil: string | null;
}

const BUSY: readonly RunStatus[] = ["queued", "running"];

/** After a button queued work: tells the live strip to look now instead of at its next turn. */
export const runsChanged = () => window.dispatchEvent(new Event("runs-changed"));

/**
 * The work going on, above every page: each run with its progress and a Stop button, then for a few
 * seconds what it did. It asks /api/runs every 2 seconds while something runs and every 15 when
 * nothing does. When a run ends or a new one starts, the page reloads its data.
 */
export function LiveRuns() {
  const router = useRouter();
  const [runs, setRuns] = useState<LiveRun[]>([]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The runs going on at the last look; null before the first.
    let busyIds: string | null = null;
    let gone = false;
    const look = async () => {
      clearTimeout(timer);
      let next: LiveRun[] | null = null;
      try {
        const res = await fetch("/api/runs", { cache: "no-store" });
        if (res.ok) next = await res.json();
      } catch {
        // The web app restarting: try again at the next turn.
      }
      if (gone) return;
      if (next) {
        setRuns(next);
        const ids = next.filter((r) => BUSY.includes(r.status)).map((r) => r.id).join(",");
        if (busyIds !== null && ids !== busyIds) router.refresh();
        busyIds = ids;
      }
      timer = setTimeout(look, next?.length ? 2_000 : 15_000);
    };
    void look();
    window.addEventListener("runs-changed", look);
    return () => {
      gone = true;
      clearTimeout(timer);
      window.removeEventListener("runs-changed", look);
    };
  }, [router]);

  if (!runs.length) return null;
  return runs.map((run) => <RunLine key={run.id} run={run} />);
}

function RunLine({ run }: { run: LiveRun }) {
  const [pending, start] = useTransition();
  const name = RUN_NAMES[run.kind] ?? run.kind;
  const p = run.progress;
  const share = p?.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;

  if (!BUSY.includes(run.status)) {
    const failed = run.status === "failed";
    const Icon = failed ? XCircle : run.status === "stopped" ? CircleSlash : CheckCircle2;
    return (
      <div
        role="status"
        title={(failed ? run.error : run.summary) ?? undefined}
        className={cn(
          "pointer-events-auto flex animate-in items-start gap-2 rounded-lg bg-popover px-3 py-2 text-xs shadow-xl ring-1 duration-300 fade-in slide-in-from-top-2",
          failed ? "text-(--tone-red-fg) ring-(--tone-red-fg)/40" : run.status === "stopped" ? "text-(--tone-gray-fg) ring-foreground/15" : "text-(--tone-green-fg) ring-(--tone-green-fg)/40",
        )}
      >
        <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" />
        <p className="line-clamp-2 min-w-0">
          <span className="font-semibold">
            {name} {failed ? "failed" : run.status === "stopped" ? "stopped" : "done"}:
          </span>{" "}
          {failed ? run.error : run.summary}
        </p>
      </div>
    );
  }

  const waiting = run.status === "queued";
  return (
    <div className="pointer-events-auto relative animate-in overflow-hidden rounded-lg bg-popover px-3 py-2 text-xs shadow-xl ring-1 ring-foreground/15 duration-300 fade-in slide-in-from-top-2">
      <div className="flex items-center gap-x-2">
        <span className="relative flex size-2" aria-hidden="true">
          {!waiting && <span className="absolute inset-0 animate-ping rounded-full bg-(--brand-2) opacity-70" />}
          <span className={cn("relative size-2 rounded-full", waiting ? "bg-(--tone-orange-fg)" : "bg-brand")} />
        </span>
        <span className="font-semibold">{name}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {waiting && run.waitUntil ? (
            <>
              <Clock className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
              Waits until {clock(run.waitUntil)}
              {p?.label ? `: ${p.label}` : ""}
            </>
          ) : waiting ? (
            "Queued, starts in a moment"
          ) : (
            p?.label ?? "Starting"
          )}
        </span>
        {p && p.total !== null && !waiting && (
          <span className="text-muted-foreground tabular-nums">
            {p.done}/{p.total}
          </span>
        )}
        <Button
          variant="ghost"
          size="xs"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await stopRun(run.id);
              runsChanged();
            })
          }
        >
          <Square aria-hidden="true" />
          Stop
        </Button>
      </div>
      {!waiting && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${name} progress`} aria-valuenow={share ?? undefined} aria-valuemin={0} aria-valuemax={100}>
          <div className="relative h-full rounded-full bg-brand transition-[width] duration-700 ease-out" style={{ width: `${share ?? 100}%` }}>
            <span className="absolute inset-0 animate-shimmer rounded-full" />
          </div>
        </div>
      )}
    </div>
  );
}
