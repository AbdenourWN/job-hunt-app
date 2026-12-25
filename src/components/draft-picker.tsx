"use client";

import { FileText, X } from "lucide-react";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { draftJobs } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { plural, took, usd } from "@/lib/format";
import { runsChanged } from "./live-runs";

interface Picking {
  picked: Set<number>;
  set(ids: number[], on: boolean): void;
  ask(): void;
}
const Picked = createContext<Picking | null>(null);

/** What a draft costs lately (the average of your last ones), and what today's cap has left (null: no cap). */
export interface DraftEstimate {
  usd: number;
  secs: number;
  capLeft: number | null;
}

/**
 * Picking jobs in the Inbox to draft them all at once. The picks stay while you change page, tab or filter;
 * `known` are the jobs still in the Inbox, so a job drafted or dropped meanwhile drops out of them. Drafting
 * always asks first, with the cost and the time.
 */
export function DraftPicker({ known, estimate, children }: { known: number[]; estimate: DraftEstimate; children: ReactNode }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = known.filter((id) => picked.has(id));
  const n = chosen.length;

  const set = (ids: number[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const draft = () =>
    start(async () => {
      await draftJobs(chosen);
      runsChanged();
      setPicked(new Set());
      setAsking(false);
      setSaid(`Drafting ${plural(n, "job")}, best score first. Each moves to Review when its draft is made; follow them in the panel in the corner.`);
    });

  const cost = n * estimate.usd;
  const fits = estimate.capLeft === null ? n : Math.max(0, Math.floor(estimate.capLeft / estimate.usd));

  return (
    <Picked.Provider value={{ picked: new Set(chosen), set, ask: () => setAsking(true) }}>
      {said && <p className="animate-rise px-1 text-sm text-muted-foreground">{said}</p>}
      {children}
      <Dialog open={asking} onOpenChange={(open) => !pending && setAsking(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Draft {plural(n, "job")}?</DialogTitle>
            <DialogDescription>One after another, best score first: a CV, a letter and a few answers each.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 text-sm">
            <li>
              About <span className="font-semibold text-foreground">{usd(cost)}</span> and <span className="font-semibold text-foreground">{took(n * estimate.secs * 1000)}</span>, at your recent average ({usd(estimate.usd)} and {Math.round(estimate.secs)} s a draft).
            </li>
            <li className="text-muted-foreground">
              {estimate.capLeft === null
                ? "No daily cap is set."
                : fits >= n
                  ? `Today's cap has ${usd(estimate.capLeft)} left: enough for all of them.`
                  : `Today's cap has ${usd(estimate.capLeft)} left: about ${plural(fits, "draft")} today, and the rest wait until midnight.`}
            </li>
            <li className="text-muted-foreground">If your Claude limit is reached, they wait for it to reset.</li>
            <li className="text-muted-foreground">Stop it any time from the panel in the corner; the drafts made by then stay.</li>
          </ul>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button disabled={pending || !n} onClick={draft} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
              <FileText aria-hidden="true" />
              {pending ? "Queuing…" : "Draft them"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Picked.Provider>
  );
}

/**
 * A tab's bar: Select this page, Select all of the tab (every page, after your filters), how many are picked in
 * all, Clear and Draft. The same height whatever is picked, so the rows below never move under your pointer.
 */
export function PickBar({ pageIds, tabIds, cost }: { pageIds: number[]; tabIds: number[]; cost: string }) {
  const ctx = useContext(Picked);
  if (!ctx) return null;
  const { picked } = ctx;
  const pageAll = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const tabAll = tabIds.length > 0 && tabIds.every((id) => picked.has(id));
  const elsewhere = [...picked].filter((id) => !tabIds.includes(id)).length;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl bg-muted/30 px-4 py-3 ring-1 ring-foreground/5">
      <Label className="cursor-pointer">
        <Checkbox checked={pageAll} disabled={!pageIds.length} onCheckedChange={(on) => ctx.set(pageIds, on)} />
        Select this page
      </Label>
      <Button variant="ghost" size="sm" disabled={!tabIds.length || tabAll} onClick={() => ctx.set(tabIds, true)}>
        Select all {tabIds.length} in this tab
      </Button>
      {/* Wide enough to stay two short lines; on a narrow screen the buttons wrap below instead. */}
      <div className="min-w-60 flex-1 text-sm">
        <p className="font-medium tabular-nums">{picked.size ? `${picked.size} picked` : "None picked"}</p>
        <p className="text-muted-foreground">
          {elsewhere ? `${elsewhere} not shown here` : "Best score first"} · {cost} each
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" disabled={!picked.size} onClick={() => ctx.set([...picked], false)}>
          <X aria-hidden="true" />
          Clear
        </Button>
        <Gated feature="draft" label="Draft jobs">
          <Button disabled={!picked.size} onClick={ctx.ask} className="min-w-36 bg-brand font-semibold text-primary-foreground shadow-[0_0_24px_-8px_var(--brand-2)] hover:bg-brand hover:brightness-110">
            <FileText aria-hidden="true" />
            {picked.size ? `Draft ${plural(picked.size, "job")}` : "Draft jobs"}
          </Button>
        </Gated>
      </div>
    </div>
  );
}

/** A job row's box. */
export function JobPickBox({ id, label }: { id: number; label: string }) {
  const ctx = useContext(Picked);
  if (!ctx) return null;
  return <Checkbox checked={ctx.picked.has(id)} onCheckedChange={(on) => ctx.set([id], on)} aria-label={`Pick ${label}`} />;
}
