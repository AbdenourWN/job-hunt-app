"use client";

import { ArrowDown, ArrowUp, Check, CircleAlert, Loader2, RotateCcw, Save, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { FieldIssue } from "@/profile/save";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** The id of the input for a place in the data ("experience.0.lines.2" → "cv-experience-0-lines-2"). */
export const fieldId = (scope: string, path: string) => `${scope}-${path.replace(/\./g, "-") || "top"}`;

/** The first problem at a place in the data, if any. */
export function issueAt(issues: FieldIssue[], path: string): string | undefined {
  return issues.find((i) => i.path === path)?.message;
}

/** A field's label, its input, a hint and its problem right under it. */
export function Field({ id, label, hint, error, optional, className, children }: { id: string; label: string; hint?: ReactNode; error?: string; optional?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
        {optional && <span className="font-normal opacity-70">(optional)</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

/** Props that tie an input to its error, for screen readers and the red outline. */
export const invalidProps = (id: string, error: string | undefined) => (error ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {});

/**
 * After a failed save: what's wrong, at the top, each line a link to its field. It takes the focus so a keyboard
 * or screen reader user lands on it; the fields keep their values and show their own problem too.
 */
export function ErrorSummary({ issues, scope, describe }: { issues: FieldIssue[]; scope: string; describe: (path: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (issues.length) ref.current?.focus();
  }, [issues]);
  if (!issues.length) return null;
  return (
    <div ref={ref} role="alert" tabIndex={-1} aria-labelledby={`${scope}-errors`} className="animate-rise rounded-xl border border-red-500/30 bg-red-500/5 p-4 outline-none focus-visible:ring-3 focus-visible:ring-red-500/30">
      <p id={`${scope}-errors`} className="flex items-center gap-2 font-medium text-red-700 dark:text-red-300">
        <CircleAlert className="size-4" aria-hidden="true" />
        Not saved: {issues.length === 1 ? "one thing needs fixing" : `${issues.length} things need fixing`}
      </p>
      <ul className="mt-2 grid gap-1 pl-6 text-sm">
        {issues.map((i) => (
          <li key={`${i.path}-${i.message}`} className="list-disc">
            {i.path ? (
              <a href={`#${fieldId(scope, i.path)}`} className="font-medium underline-offset-2 hover:underline">
                {describe(i.path)}
              </a>
            ) : null}
            {i.path ? ": " : ""}
            {i.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Stays at the bottom of the screen while there are changes: Save, or put everything back as it was. */
export function SaveBar({ dirty, pending, saved, onSave, onReset, what }: { dirty: boolean; pending: boolean; saved: boolean; onSave: () => void; onReset: () => void; what: string }) {
  return (
    <div className={cn("sticky bottom-3 z-20 transition-all duration-200 motion-reduce:transition-none", dirty || saved ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0")}>
      <div role="status" className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-(--brand-1)/25 bg-popover/95 px-4 py-2.5 shadow-lg shadow-(color:--glow) backdrop-blur">
        {saved && !dirty ? (
          <p className="flex flex-1 items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
            <Check className="size-4" aria-hidden="true" />
            Saved. The next AI request uses it.
          </p>
        ) : (
          <>
            <p className="flex-1 text-sm">
              <span className="font-medium">Unsaved changes</span> <span className="text-muted-foreground">to your {what}</span>
            </p>
            <Button variant="ghost" size="sm" onClick={onReset} disabled={pending}>
              <RotateCcw aria-hidden="true" />
              Undo all
            </Button>
            <Button size="sm" onClick={onSave} disabled={pending} className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110">
              {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save aria-hidden="true" />}
              Save
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Up, down and remove for one item of a list. The label names the item for screen readers ("job 2"). */
export function ItemControls({ index, count, label, onMove, onRemove }: { index: number; count: number; label: string; onMove: (to: number) => void; onRemove: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${label}`} onClick={onRemove} className="text-muted-foreground hover:text-red-600">
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );
}

/** A copy of the list with one item moved. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** A picked value as a pill, and its remove button: the big ones setup uses. */
export const CHIP = "inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border border-primary/70 bg-primary/15 pr-1 pl-3.5 text-[15px] font-medium";
export const CHIP_X = "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";

/**
 * A list of short values as chips: type and press Enter (or a comma) to add, Backspace in an empty box to remove
 * the last, × to remove any. Pasting "a, b, c" adds three.
 */
export function ChipsInput({ id, values, onChange, placeholder, invalid, describedBy, large }: { id: string; values: string[]; onChange: (v: string[]) => void; placeholder: string; invalid?: boolean; describedBy?: string; large?: boolean }) {
  const [draft, setDraft] = useState("");
  const add = (text: string) => {
    const parts = text
      .split(/[,\n]/)
      .map((p) => p.trim())
      .filter((p) => p && !values.includes(p));
    if (parts.length) onChange([...values, ...parts]);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.key === ",") && draft.trim()) {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && values.length) onChange(values.slice(0, -1));
  };
  return (
    <div className={cn("flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input px-1.5 py-1 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30", large && "min-h-13 gap-2 rounded-[10px] p-1.5", invalid && "border-destructive ring-3 ring-destructive/20")}>
      {values.map((v, i) => (
        <span key={`${v}-${i}`} className={large ? CHIP : "inline-flex max-w-full items-center gap-1 rounded-md bg-(--glow) py-0.5 pr-0.5 pl-2 text-sm ring-1 ring-(--brand-1)/15 ring-inset"}>
          <span className="truncate">{v}</span>
          <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((_, j) => j !== i))} className={large ? CHIP_X : "rounded p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => draft.trim() && add(draft)}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          if (/[,\n]/.test(text)) {
            e.preventDefault();
            add(text);
          }
        }}
        placeholder={values.length ? "Add more…" : placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn("h-7 min-w-32 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground", large && "h-10 px-2 text-[15px]")}
      />
    </div>
  );
}
