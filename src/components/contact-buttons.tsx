"use client";

import { ChevronDown, UserSearch } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { findContacts } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { runsChanged } from "./live-runs";

/** Find a contact (or search again): queues the web search for this application. Busy while one is queued or running. */
export function FindContactsButton({ jobId, busy, again, cost }: { jobId: number; busy: boolean; again: boolean; cost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="contacts" label="Find a contact">
      <Button
        variant={again ? "outline" : "default"}
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await findContacts(jobId);
            runsChanged();
          })
        }
        className={again ? undefined : "bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"}
      >
        <UserSearch className={busy ? "animate-pulse" : undefined} aria-hidden="true" />
        {busy ? "Searching…" : again ? "Search again" : "Find a contact"}
        {!busy && <span className={cn("text-xs font-normal", again ? "text-muted-foreground" : "opacity-80")}>{cost}</span>}
      </Button>
    </Gated>
  );
}

/** A line that opens to show more: what the checks threw out, Claude's notes. */
export function Reveal({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2 gap-1.5 text-muted-foreground hover:text-foreground" />}>
        {label}
        <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1.5 text-sm text-foreground/90">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
