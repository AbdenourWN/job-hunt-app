"use client";

import { Trash2, X } from "lucide-react";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { deleteDroppedJobs } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { plural } from "@/lib/format";

interface Picking {
  picked: Set<number>;
  total: number;
  set(ids: number[], on: boolean): void;
  ask(what: "picked" | "all"): void;
}
const Picked = createContext<Picking | null>(null);

/**
 * Picking dropped jobs to delete them. The picks stay while you change page or filter; `known` is every dropped job,
 * so one restored meanwhile drops out of them. Deleting always asks first, with how many, and sends exactly the jobs
 * it counted.
 */
export function DroppedPicker({ known, children }: { known: number[]; children: ReactNode }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [asking, setAsking] = useState<"picked" | "all" | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = known.filter((id) => picked.has(id));
  const going = asking === "all" ? known : chosen;
  const n = going.length;

  const set = (ids: number[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const remove = () =>
    start(async () => {
      const { deleted, foldersLeft } = await deleteDroppedJobs(going);
      setPicked(new Set());
      setAsking(null);
      setSaid(`Deleted ${plural(deleted, "job")}.${foldersLeft ? ` ${plural(foldersLeft, "draft folder")} couldn't go to the Recycle Bin or Trash and stayed in data/drafts.` : ""}`);
    });

  return (
    <Picked.Provider value={{ picked: new Set(chosen), total: known.length, set, ask: setAsking }}>
      {children}
      {said && <p className="animate-rise px-1 text-sm text-muted-foreground">{said}</p>}
      <Dialog open={asking !== null} onOpenChange={(open) => !open && !pending && setAsking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {plural(n, "job")} for good?</DialogTitle>
            <DialogDescription>This can&apos;t be undone: Restore won&apos;t be able to bring them back.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 text-sm">
            {asking === "all" && <li className="font-medium">This is every dropped job, including any your filters hide.</li>}
            <li className="text-muted-foreground">Their drafts, form fills and contacts are deleted too. Draft folders go to the Recycle Bin (the Trash on a Mac or Linux).</li>
            <li className="text-muted-foreground">A collect won&apos;t bring them back. A link you paste in Add a job still can.</li>
          </ul>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button variant="destructive" disabled={pending || !n} onClick={remove}>
              <Trash2 aria-hidden="true" />
              {pending ? "Deleting…" : `Delete ${plural(n, "job")}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Picked.Provider>
  );
}

/** Delete every dropped job, at the top of the page. It asks first. */
export function DeleteAllDropped() {
  const ctx = useContext(Picked);
  if (!ctx?.total) return null;
  return (
    <Button variant="destructive" size="lg" onClick={() => ctx.ask("all")}>
      <Trash2 aria-hidden="true" />
      Delete all {ctx.total}
    </Button>
  );
}

/**
 * The bar above the list: Select this page, Select all shown (every page, after your filters), how many are picked in
 * all, Clear and Delete. The same height whatever is picked, so the rows below never move under your pointer.
 */
export function DroppedPickBar({ pageIds, shownIds }: { pageIds: number[]; shownIds: number[] }) {
  const ctx = useContext(Picked);
  if (!ctx) return null;
  const { picked } = ctx;
  const pageAll = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const shownAll = shownIds.length > 0 && shownIds.every((id) => picked.has(id));
  const elsewhere = [...picked].filter((id) => !shownIds.includes(id)).length;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl bg-muted/30 px-4 py-3 ring-1 ring-foreground/5">
      <Label className="cursor-pointer">
        <Checkbox checked={pageAll} disabled={!pageIds.length} onCheckedChange={(on) => ctx.set(pageIds, on)} />
        Select this page
      </Label>
      <Button variant="ghost" size="sm" disabled={!shownIds.length || shownAll} onClick={() => ctx.set(shownIds, true)}>
        Select all {shownIds.length} shown
      </Button>
      <div className="min-w-40 flex-1 text-sm">
        <p className="font-medium tabular-nums">{picked.size ? `${picked.size} picked` : "None picked"}</p>
        <p className="text-muted-foreground">{elsewhere ? `${elsewhere} not shown here` : "Picks stay while you change page"}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" disabled={!picked.size} onClick={() => ctx.set([...picked], false)}>
          <X aria-hidden="true" />
          Clear
        </Button>
        <Button variant="destructive" disabled={!picked.size} onClick={() => ctx.ask("picked")} className="min-w-36">
          <Trash2 aria-hidden="true" />
          Delete selected{picked.size ? ` (${picked.size})` : ""}
        </Button>
      </div>
    </div>
  );
}

/** A dropped job's box. */
export function DroppedPickBox({ id, label }: { id: number; label: string }) {
  const ctx = useContext(Picked);
  if (!ctx) return null;
  return <Checkbox checked={ctx.picked.has(id)} onCheckedChange={(on) => ctx.set([id], on)} aria-label={`Pick ${label}`} />;
}
