"use client";

import { Wand2 } from "lucide-react";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { fillForms } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { plural } from "@/lib/format";
import { runsChanged } from "./live-runs";

const MAX = 20;
const Picked = createContext<{ picked: Set<number>; toggle(id: number, on: boolean): void } | null>(null);

/**
 * Review's "Open and fill several forms": a bar with Select all and the button, above the drafts, each of which
 * gets a box. `fillable` are the drafts that can be picked: not LinkedIn, not already being filled.
 */
export function FillPicker({ fillable, children }: { fillable: number[]; children: ReactNode }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // A draft picked before its fill was queued from its own page can't be picked any more.
  const chosen = fillable.filter((id) => picked.has(id));
  const all = fillable.length > 0 && chosen.length === fillable.length;

  const toggle = (id: number, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const fill = () =>
    start(async () => {
      const { queued, linkedIn, busy } = await fillForms(chosen);
      runsChanged();
      setPicked(new Set());
      const parts = [queued ? `Filling ${plural(queued, "form")} one after another, each in its own tab of the apply browser. Each tab comes to the front while it's filled: let them all finish before you start on them.` : "Nothing to fill."];
      if (linkedIn) parts.push(`${plural(linkedIn, "LinkedIn job")} left to you: Easy Apply is yours.`);
      if (busy) parts.push(`${plural(busy, "form")} already being filled.`);
      setSaid(parts.join(" "));
    });

  return (
    <Picked.Provider value={{ picked, toggle }}>
      <div className="grid gap-3">
        {/* The same lines whatever is picked, so the list below never moves under your pointer. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl bg-card/60 px-4 py-3 ring-1 ring-foreground/10">
          <Label className="cursor-pointer">
            <Checkbox checked={all} disabled={!fillable.length || pending} onCheckedChange={(on) => setPicked(on ? new Set(fillable) : new Set())} />
            Select all
          </Label>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium tabular-nums">{chosen.length ? `${chosen.length} picked` : "None picked"}</p>
            <p className="text-muted-foreground">Their forms open and fill one after another · about $0.01 to $0.03 a form</p>
          </div>
          <Gated feature="fill" label="Open and fill forms">
            <Button
              disabled={!chosen.length || chosen.length > MAX || pending}
              onClick={fill}
              className="min-w-48 bg-brand font-semibold text-primary-foreground shadow-[0_0_24px_-8px_var(--brand-2)] hover:bg-brand hover:brightness-110"
            >
              <Wand2 className={pending ? "animate-pulse" : ""} aria-hidden="true" />
              {chosen.length > MAX ? `${MAX} at a time` : chosen.length === 1 ? "Open and fill the form" : chosen.length ? `Open and fill ${chosen.length} forms` : "Open and fill forms"}
            </Button>
          </Gated>
        </div>
        {said && <p className="animate-rise px-1 text-sm text-muted-foreground">{said}</p>}
        {children}
      </div>
    </Picked.Provider>
  );
}

/** A draft's box in the list. Disabled when it can't be filled from here; the row says why. */
export function PickBox({ draftId, label, disabled }: { draftId: number; label: string; disabled: boolean }) {
  const ctx = useContext(Picked);
  if (!ctx) return null;
  return <Checkbox checked={!disabled && ctx.picked.has(draftId)} disabled={disabled} onCheckedChange={(on) => ctx.toggle(draftId, on)} aria-label={`Pick ${label}`} />;
}
