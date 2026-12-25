"use client";

import { ChevronDown, ExternalLink, FileText, Gauge, Lock, MoreHorizontal, RefreshCw, RotateCcw, Search, Send, Sparkles, Square, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { collectNow, draftJobs, dropJob, fitNow, refitAll, restoreDropped, setSent, stopRun } from "@/app/actions";
import { Gated, setupLink, useClosed } from "@/components/gates";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { JobStage } from "@/db/schema";
import { usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { runsChanged } from "./live-runs";
import { SHORTCUTS, shortcutLabel } from "@/lib/shortcuts";
import { ShortcutKey, useShortcut } from "./shortcuts";

/** Collect now. While a collect runs, the button says so; pressing it again changes nothing. */
export function CollectButton({ busy }: { busy: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="collect" label="Collect" size="lg" className="h-10 px-4">
      <Button
        size="lg"
        className="h-10 bg-brand px-4 font-semibold text-primary-foreground shadow-[0_0_28px_-8px_var(--brand-2)] transition-[filter,box-shadow] hover:bg-brand hover:shadow-[0_0_32px_-6px_var(--brand-2)] hover:brightness-110"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await collectNow();
            runsChanged();
          })
        }
      >
        <RefreshCw className={cn(pending || busy ? "animate-spin" : "")} aria-hidden="true" />
        {busy ? "Collecting…" : "Collect now"}
      </Button>
    </Gated>
  );
}

/**
 * Fit-checks the jobs waiting for their score: the ones that passed the free checks, and the ones you restored.
 * Shown only when there are some; it says how many and about what they cost.
 */
export function FitButton({ count, cost, busy }: { count: number; cost: string; busy: boolean }) {
  const [pending, start] = useTransition();
  if (!count && !busy) return null;
  return (
    <Gated feature="fit" label={`Fit check ${count} job${count === 1 ? "" : "s"}`} size="lg" className="h-10 px-4">
      <Button
        size="lg"
        variant="outline"
        className="h-10 px-4 font-semibold"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await fitNow();
            runsChanged();
          })
        }
      >
        <Gauge className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Fit checking…" : `Fit check ${count} job${count === 1 ? "" : "s"}`}
        {!busy && <span className="text-xs font-normal text-muted-foreground">{cost}</span>}
      </Button>
    </Gated>
  );
}

/** What fit-checking every job again would take, read by the Inbox. */
export interface RefitEstimate {
  /** The jobs it would score: every scored one (drafted ones keep theirs) and the ones waiting for a score. */
  count: number;
  requests: number;
  usd: number;
  secs: number;
  /** What's left of today's cap; null when there is no cap. */
  capLeft: number | null;
}

/** Fit-checks every job with a score again, once you've seen what it costs and takes. */
export function RefitAllButton({ estimate, busy }: { estimate: RefitEstimate; busy: boolean }) {
  const closed = useClosed("fit");
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { count, requests, capLeft } = estimate;
  // Closed, the Fit check button beside it already says what is missing.
  if (!count || closed) return null;
  const minutes = Math.max(1, Math.round(estimate.secs / 60));
  return (
    <>
      <Button size="lg" variant="ghost" className="h-10 px-3" disabled={busy} onClick={() => setOpen(true)} title="Fit check every job again">
        <RotateCcw aria-hidden="true" />
        Re-fit all
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Fit check all {count} jobs again?</DialogTitle>
            <DialogDescription>
              Claude scores them again with your profile and CV as they are now: {requests} request{requests === 1 ? "" : "s"}, about {usd(estimate.usd)} and{" "}
              {minutes} minute{minutes === 1 ? "" : "s"}.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
            <li>Worth it after you change your profile, your CV or the fit model. Otherwise the scores barely move.</li>
            <li>Each job keeps its old score until its new one comes. Jobs you drafted keep theirs.</li>
            <li>A job can drop for a deal-breaker, and new 70+ jobs may be drafted by themselves (up to your daily number).</li>
            {capLeft !== null && (
              <li>
                {capLeft >= estimate.usd
                  ? `Today's cap has ${usd(capLeft)} left: enough for all of it.`
                  : `Today's cap has ${usd(capLeft)} left: the rest waits for midnight, then carries on where it stopped.`}
              </li>
            )}
          </ul>
          {said && <p className="text-sm text-(--tone-red-fg)">{said}</p>}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  if (!(await refitAll())) return setSaid("A fit check is already going: try again when it ends.");
                  setOpen(false);
                  runsChanged();
                })
              }
              className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"
            >
              <Gauge className={pending ? "animate-pulse" : ""} aria-hidden="true" />
              Fit check {count} jobs again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Why you drop a job: the reason the Dropped page shows and filters by, and its key in the drop dialog. All on the
 * left hand, the first letter where it is there: X opens the dialog, X again drops it as "Not interested".
 */
const DROP_REASONS: [reason: string, key: string][] = [
  ["Not interested", "x"],
  ["Expired", "e"],
  ["No longer accepting applications", "c"],
  ["Already applied", "a"],
  ["Wrong place", "w"],
  ["Too senior", "t"],
  ["Wrong stack", "s"],
  ["Internship", "b"],
  ["Needs another language", "f"],
  ["No visa sponsorship", "v"],
  ["Scam or spam", "q"],
  ["Other", "r"],
];

export interface RowJob {
  id: number;
  title: string;
  company: string;
  url: string;
}

/** Drafts this job again with its CV made the other way: written from your detailed resume, or chosen from your CV. */
export function OtherModeButton({ id, tailored, cost }: { id: number; tailored: boolean; cost: string }) {
  const [state, setState] = useState<"" | "queued">("");
  const [pending, start] = useTransition();
  const Icon = tailored ? FileText : Sparkles;
  return (
    <Gated feature="draft" label="Draft the other way" size="lg">
      <Button
        size="lg"
        variant="outline"
        disabled={pending || state === "queued"}
        onClick={() =>
          start(async () => {
            await draftJobs([id], tailored ? "lines" : "tailored");
            setState("queued");
            runsChanged();
          })
        }
      >
        <Icon aria-hidden="true" />
        {state === "queued" ? "Draft queued" : tailored ? "Draft with my CV's lines" : "Draft a tailored CV"}
        <span className="text-xs font-normal text-muted-foreground">{cost}</span>
      </Button>
    </Gated>
  );
}

/** A job row's menu: open it, draft it, drop it, or open the posting. `draftCost` is "about $0.08", from your last drafts. */
export function JobRowMenu({ job, draftCost }: { job: RowJob; draftCost: string }) {
  const closed = useClosed("draft");
  const [dropping, setDropping] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-9" aria-label={`Actions for ${job.title} at ${job.company}`} />}>
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem render={<Link href={`/jobs/${job.id}`} />}>Open job page</DropdownMenuItem>
            <DropdownMenuItem render={<a href={job.url} target="_blank" rel="noopener noreferrer" />}>
              Open the posting
              <ExternalLink className="ml-auto" aria-hidden="true" />
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {closed ? (
              <DropdownMenuItem render={<Link href={setupLink(closed)} title={closed.why} />}>
                <Lock aria-hidden="true" />
                Draft this
                <span className="ml-auto text-xs text-muted-foreground">needs {closed.needs}</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    await draftJobs([job.id]);
                    runsChanged();
                  })
                }
              >
                <FileText aria-hidden="true" />
                Draft this
                <span className="ml-auto text-xs text-muted-foreground">{draftCost}</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          {/* Apart from "Draft this", so the paid item and the destructive one are hard to mix up. */}
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem variant="destructive" onClick={() => setDropping(true)}>
              <Trash2 aria-hidden="true" />
              Drop…
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropDialog job={job} open={dropping} onOpenChange={setDropping} />
    </>
  );
}

/** A job page's buttons: draft it (again), drop or restore it, open the posting. */
export function JobButtons({ job, stage, drafted, sent, draftCost }: { job: RowJob; stage: JobStage; drafted: boolean; sent: boolean; draftCost: string }) {
  const [dropping, setDropping] = useState(false);
  const [pending, start] = useTransition();
  const postingRef = useRef<HTMLAnchorElement>(null);
  const draftRef = useRef<HTMLButtonElement>(null);
  useShortcut(SHORTCUTS.posting, postingRef);
  useShortcut(SHORTCUTS.draft, draftRef, stage !== "dropped" && (drafted || !sent));
  const dropRef = useRef<HTMLButtonElement>(null);
  useShortcut(SHORTCUTS.drop, dropRef, stage !== "dropped");
  const posting = (
    <a ref={postingRef} href={job.url} target="_blank" rel="noopener noreferrer" title={`Shortcut: ${shortcutLabel(SHORTCUTS.posting)}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
      <ExternalLink aria-hidden="true" />
      Open the posting
      <ShortcutKey shortcut={SHORTCUTS.posting} />
    </a>
  );
  if (stage === "dropped") {
    return (
      <>
        {posting}
        <Button size="lg" className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110" disabled={pending} onClick={() => start(() => restoreDropped(job.id))}>
          <Undo2 aria-hidden="true" />
          Restore
        </Button>
      </>
    );
  }
  return (
    <>
      {posting}
      {/* Nothing left to draft for an application you sent without one. */}
      {(drafted || !sent) && (
        <Gated feature="draft" label={drafted ? "Draft again" : "Draft this"} size="lg">
          <Button
            ref={draftRef}
            variant="outline"
            size="lg"
            disabled={pending}
            title={`Shortcut: ${shortcutLabel(SHORTCUTS.draft)}`}
            onClick={() =>
              start(async () => {
                await draftJobs([job.id]);
                runsChanged();
              })
            }
          >
            <FileText aria-hidden="true" />
            {drafted ? "Draft again" : "Draft this"}
            <span className="text-xs font-normal text-muted-foreground">{draftCost}</span>
            <ShortcutKey shortcut={SHORTCUTS.draft} />
          </Button>
        </Gated>
      )}
      {/* A job with a draft has this button in Review. */}
      {!drafted && <SentButton id={job.id} sent={sent} />}
      <Button ref={dropRef} variant="destructive" size="lg" title={`Shortcut: ${shortcutLabel(SHORTCUTS.drop)}`} onClick={() => setDropping(true)}>
        <Trash2 aria-hidden="true" />
        Drop…
        <ShortcutKey shortcut={SHORTCUTS.drop} />
      </Button>
      <DropDialog job={job} open={dropping} onOpenChange={setDropping} />
    </>
  );
}

/** Stop for a queued or running run: a running one stops after the item it is on. */
export function StopButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await stopRun(id);
          runsChanged();
        })
      }
    >
      <Square aria-hidden="true" />
      Stop
    </Button>
  );
}

/** One-click Restore for a dropped job's row. */
export function RestoreButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => start(() => restoreDropped(id))}>
      <Undo2 aria-hidden="true" />
      Restore
    </Button>
  );
}

/** "Sent it myself": Applications tracks the job from here, with or without a draft. It never marks the job applied. */
export function SentButton({ id, sent }: { id: number; sent: boolean }) {
  const [pending, start] = useTransition();
  const ref = useRef<HTMLButtonElement>(null);
  // Only for "Sent it myself": "Not sent after all" stays a click, so a key can't undo it by mistake.
  useShortcut(SHORTCUTS.sent, ref, !sent);
  return sent ? (
    <Button variant="outline" size="lg" disabled={pending} onClick={() => start(() => setSent(id, false))}>
      <Undo2 aria-hidden="true" />
      Not sent after all
    </Button>
  ) : (
    <Button
      ref={ref}
      size="lg"
      className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"
      disabled={pending}
      title={`Shortcut: ${shortcutLabel(SHORTCUTS.sent)}`}
      onClick={() => start(() => setSent(id, true))}
    >
      <Send aria-hidden="true" />
      Sent it myself
      <ShortcutKey shortcut={SHORTCUTS.sent} onBrand />
    </Button>
  );
}

function DropDialog({ job, open, onOpenChange }: { job: RowJob; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  // Focus starts on the dialog, not the note, so the reasons' keys work at once: X, then X drops.
  const popupRef = useRef<HTMLDivElement>(null);
  const drop = (reason: string) =>
    start(async () => {
      await dropJob(job.id, note.trim() ? `${reason}: ${note.trim()}` : reason);
      onOpenChange(false);
    });
  // A reason's key drops the job with it, unless you're typing the note. The dialog is the "are you sure".
  const onKey = (e: React.KeyboardEvent) => {
    if (pending || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
    if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return;
    const hit = DROP_REASONS.find(([, key]) => key === e.key.toLowerCase());
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    drop(hit[0]);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={popupRef} initialFocus={popupRef} className="sm:max-w-lg" onKeyDownCapture={onKey}>
        <DialogHeader>
          <DialogTitle>Drop this job?</DialogTitle>
          <DialogDescription>
            {job.title} at {job.company}. It moves to Dropped, where you can restore it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={`note-${job.id}`}>Note (optional, write it first)</Label>
          <Textarea id={`note-${job.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to remember about it" rows={2} />
        </div>
        <div className="grid gap-2">
          <p className="text-sm font-medium">
            Why<span className="font-normal text-muted-foreground">: press its key or click it to drop</span>
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {DROP_REASONS.map(([reason, key]) => (
              <Button
                key={reason}
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => drop(reason)}
                className="h-auto min-h-8 justify-between gap-2 py-1.5 text-left font-normal whitespace-normal hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                {reason}
                <ShortcutKey shortcut={{ key }} />
              </Button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface FilterSelect {
  name: string;
  label: string;
  value: string;
  /** The value that means "no filter": left out of the address. */
  emptyValue: string;
  options: { value: string; label: string }[];
}

/** The search box (with `q`), the selects and Clear filters. Each change goes in the address, so the page filters on the server and a filter survives a reload. */
export function FilterBar({ path, q, selects = [], keep = [], searching = "title or company" }: { path: string; q?: string; selects?: FilterSelect[]; keep?: string[]; searching?: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(q ?? "");
  // The address can change without this box (Back, a link back to the list): it shows what the list is filtered by.
  const [addressQ, setAddressQ] = useState(q);
  if (q !== addressQ) {
    setAddressQ(q);
    setText(q ?? "");
  }

  // A filter change starts the list again at its first page; `keep` (the open tab, rows per page) stays.
  const go = (changes: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const k of keep) if (search.get(k)) params.set(k, search.get(k)!);
    const current: Record<string, string> = { q: text, ...Object.fromEntries(selects.map((s) => [s.name, s.value])), ...changes };
    const empty = new Map(selects.map((s) => [s.name, s.emptyValue]));
    for (const [k, v] of Object.entries(current)) if (v && v !== empty.get(k)) params.set(k, v);
    const query = params.toString();
    startTransition(() => router.push(query ? `${path}?${query}` : path, { scroll: false }));
  };

  const filtering = !!q || selects.some((s) => s.value !== s.emptyValue);
  const clear = () => {
    setText("");
    go({ q: "", ...Object.fromEntries(selects.map((s) => [s.name, s.emptyValue])) });
  };

  return (
    <form
      className="flex animate-rise flex-wrap items-center gap-2.5"
      aria-label="Filter"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        go({ q: text });
      }}
    >
      {q !== undefined && (
      <div className="relative max-w-sm flex-[1_1_260px]">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <label className="sr-only" htmlFor="filter-q">
          Search {searching}
        </label>
        <Input
          id="filter-q"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Search ${searching}, then Enter`}
          className="h-10 bg-card/80 pl-9"
        />
      </div>
      )}
      {selects.map((s) => (
        <Select key={s.name} items={s.options} value={s.value} onValueChange={(value) => go({ [s.name]: (value as string | null) ?? "" })}>
          <SelectTrigger aria-label={s.label} className="h-10 min-w-40 bg-card/80 data-[size=default]:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {s.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {filtering && (
        <Button type="button" variant="ghost" className="h-10 gap-1.5 px-3 text-muted-foreground hover:text-foreground" disabled={pending} onClick={clear}>
          <X aria-hidden="true" />
          Clear filters
        </Button>
      )}
      {pending && <span className="text-sm text-muted-foreground">Updating…</span>}
    </form>
  );
}

/** A card whose content folds away. */
export function CollapsibleCard({ title, count, defaultOpen = false, children }: { title: ReactNode; count?: number; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<Card className="animate-rise gap-0 py-0" />}>
      <CardHeader className="py-2">
        <CardTitle className="flex min-h-10 items-center gap-2.5 font-semibold">
          {title}
          {count !== undefined && <span className="rounded-full bg-(--tone-gray-bg) px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{count}</span>}
        </CardTitle>
        <CardAction className="self-center">
          <CollapsibleTrigger render={<Button variant="ghost" className="h-9 gap-1.5 px-3 text-primary" />}>
            {open ? "Hide" : "Show"}
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden="true" />
          </CollapsibleTrigger>
        </CardAction>
      </CardHeader>
      <CollapsibleContent>
        <CardContent className="border-t px-0 pb-1">{children}</CardContent>
      </CollapsibleContent>
    </Collapsible>
  );
}
