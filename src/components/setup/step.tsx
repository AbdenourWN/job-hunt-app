"use client";
/** What every setup step is built from: its heading, what's missing, the bar with the one button that saves, and big fields. */
import { ArrowLeft, ArrowRight, Check, CircleAlert, Info, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Problem } from "@/setup/problem";

export const BIG_INPUT = "h-12 rounded-[10px] px-3.5 text-base md:text-base";
export const BIG_OUTLINE = cn(buttonVariants({ variant: "outline" }), "h-11 gap-2 rounded-[10px] px-4 text-[15px] font-semibold");

// What you typed on a step you left with Back, until it's saved. Only this window remembers it.
const kept = new Map<string, unknown>();

/** Like useState, and going back a step and returning finds what you typed. No key: it is forgotten as usual. */
export function useKept<T>(key: string | null, initial: T | (() => T)): [T, (next: T | ((now: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (key && kept.has(key) ? (kept.get(key) as T) : typeof initial === "function" ? (initial as () => T)() : initial));
  const set = (next: T | ((now: T) => T)) =>
    setValue((now) => {
      const v = typeof next === "function" ? (next as (now: T) => T)(now) : next;
      if (key) kept.set(key, v);
      return v;
    });
  return [value, set];
}
const forget = (prefix: string) => [...kept.keys()].filter((k) => k.startsWith(`${prefix}.`)).forEach((k) => kept.delete(k));

export interface Step {
  problems: Problem[];
  pending: boolean;
  submit: () => void;
  /** What's wrong with this field, if anything. */
  at: (field: string) => string | undefined;
  /** Takes a field's problem away once you change it. */
  clear: (field: string) => void;
}

/** Saving a step: everything at once, then on to the next page. `name` is the step's own prefix for useKept. */
export function useStep(name: string, save: () => Promise<Problem[]>, next: string): Step {
  const router = useRouter();
  const [problems, setProblems] = useState<Problem[]>([]);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      let found: Problem[];
      try {
        found = await save();
      } catch {
        found = [{ field: "", text: "It couldn't be saved. Try again, and restart the app if it keeps happening." }];
      }
      setProblems(found);
      if (found.length) return;
      forget(name);
      router.push(next);
    });
  return { problems, pending, submit, at: (field) => problems.find((p) => p.field === field)?.text, clear: (field) => setProblems((all) => (all.some((p) => p.field === field) ? all.filter((p) => p.field !== field) : all)) };
}

/** Goes to a field, or to the closest part of the page that holds it. */
function goTo(field: string) {
  let id = field;
  while (id && !document.getElementById(id)) id = id.includes("-") ? id.slice(0, id.lastIndexOf("-")) : "";
  const el = id ? document.getElementById(id) : null;
  if (!el) return;
  const target = el.matches("input, textarea, button, select, a[href]") ? el : (el.querySelector<HTMLElement>("input:checked, input, textarea, button") ?? el);
  target.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** What's missing, at the top. It takes the focus; each line leads to its question. */
export function Problems({ problems }: { problems: Problem[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!problems.length) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "center" });
    // Only a new press moves you here, not fixing one of several.
  }, [problems.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!problems.length) return null;
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="flex animate-rise gap-3 rounded-xl border border-(--tone-red-fg)/35 bg-(--tone-red-bg) px-4 py-3 text-[15px] text-(--tone-red-fg) outline-none focus-visible:ring-3 focus-visible:ring-(--tone-red-fg)/30">
      <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="grid gap-1">
        <p className="font-semibold">{problems.length === 1 ? "One thing to fix first:" : `${problems.length} things to fix first:`}</p>
        <ul className="grid gap-1">
          {problems.map((p) => (
            <li key={`${p.field}-${p.text}`}>
              {p.field ? (
                <button type="button" onClick={() => goTo(p.field)} className="text-left underline decoration-current/40 underline-offset-4 hover:decoration-current">
                  {p.text}
                </button>
              ) : (
                p.text
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** A step's page: its heading, its questions, and the bar at the bottom that is always in sight. */
export function StepPage({ title, lead, step, back, hint, label = "Save and continue", children }: { title: string; lead: string; step: Step; back: string | null; hint?: ReactNode; label?: string; children: ReactNode }) {
  useEffect(() => {
    document.getElementById("step-title")?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <main className="mx-auto grid w-full max-w-[832px] flex-1 content-start gap-7 px-4 pt-8 pb-12">
        <header className="grid animate-rise gap-1.5">
          <h1 id="step-title" tabIndex={-1} className="text-[28px] leading-tight font-bold tracking-tight text-balance outline-none sm:text-[33px]">
            {title}
          </h1>
          <p className="text-[17px] text-muted-foreground">{lead}</p>
        </header>
        <Problems problems={step.problems} />
        {children}
      </main>
      <StepBar back={back}>
        {hint && <span className="hidden min-w-0 items-center gap-2 text-sm text-muted-foreground sm:flex">{hint}</span>}
        <Button size="lg" disabled={step.pending} onClick={step.submit} className="h-12 gap-2 rounded-[10px] px-5.5 text-base font-semibold">
          {step.pending && <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {step.pending ? "Saving…" : label}
          {!step.pending && <ArrowRight className="size-5" aria-hidden="true" />}
        </Button>
      </StepBar>
    </>
  );
}

/** The bar at the bottom: Back on the left, the way on at the right. */
export function StepBar({ back, children }: { back: string | null; children: ReactNode }) {
  return (
    <div data-setup-bar="" className="sticky bottom-0 z-30 border-t bg-[color-mix(in_oklab,var(--background),var(--card)_60%)]">
      <div className="mx-auto flex min-h-20 w-full max-w-[832px] items-center gap-3 px-4 py-3">
        {back && (
          <Link href={back} className={cn(BIG_OUTLINE, "h-12 text-base")}>
            <ArrowLeft className="size-5" aria-hidden="true" />
            Back
          </Link>
        )}
        <div className="ml-auto flex min-w-0 items-center justify-end gap-4">{children}</div>
      </div>
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return (
    <>
      <Info className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </>
  );
}

/** One question: its label, a hint, what's wrong with it, and its control. */
export function Question({ id, label, note, tag, hint, error, group, action, children }: { id: string; label: string; note?: string; tag?: ReactNode; hint?: ReactNode; error?: string; group?: boolean; action?: ReactNode; children: ReactNode }) {
  const Label = group ? "p" : "label";
  return (
    <div
      id={group ? id : undefined}
      role={group ? "group" : undefined}
      aria-labelledby={group ? `${id}-label` : undefined}
      aria-describedby={group && error ? `${id}-error` : undefined}
      className={cn("grid gap-2.5", error && "border-l-2 border-(--tone-red-fg) pl-4")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Label id={`${id}-label`} htmlFor={group ? undefined : id} className="text-[15px] font-semibold">
            {label}
            {note && <span className="font-normal text-muted-foreground"> {note}</span>}
          </Label>
          {tag}
        </div>
        {action}
      </div>
      {error && (
        <p id={`${id}-error`} className="flex items-center gap-1.5 text-sm text-(--tone-red-fg)">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A big chip you press on or off. */
export function Pill({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border px-4 text-[15px] transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        on ? "border-primary bg-primary/15 font-medium" : "border-input hover:border-primary/50 hover:bg-muted/50",
      )}
    >
      {on && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </button>
  );
}
