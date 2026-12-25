"use client";

import { AppWindow, BookmarkPlus, Check, ExternalLink, MousePointerClick, Wand2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { fillForm, openApplyBrowser, openJob, saveAnswer, showForm } from "@/app/actions";
import { Gated, useClosed } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { runsChanged } from "./live-runs";
import { SHORTCUTS, shortcutLabel, type Shortcut } from "@/lib/shortcuts";
import { ShortcutKey, useShortcut } from "./shortcuts";

export const MAIN = "bg-brand font-semibold text-primary-foreground shadow-[0_0_28px_-8px_var(--brand-2)] hover:bg-brand hover:brightness-110";

/**
 * Open and fill the form, fill the page you're on, open the posting without filling, or bring the filled form back
 * to the front. A LinkedIn job goes in two steps instead: open its posting, press Apply there until you reach the
 * company's form, then say so: the app can't get there by itself, and there's nothing to fill on LinkedIn.
 */
export function FillButtons({ jobId, draftId, targetId, linkedIn, busy }: { jobId: number; draftId: number; targetId: string | null; linkedIn: boolean; busy: boolean }) {
  const [pending, start] = useTransition();
  const [gone, setGone] = useState(false);
  const closed = useClosed("fill");
  const fillRef = useRef<HTMLButtonElement>(null);
  useShortcut(SHORTCUTS.fill, fillRef);
  const fill = (how: "open" | "current") =>
    start(async () => {
      await fillForm(draftId, how);
      runsChanged();
    });
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {linkedIn ? (
        <>
          <OpenJobButton jobId={jobId} label="1. Open the posting" shortcut={SHORTCUTS.openWithoutFilling} />
          <Gated feature="fill" label="2. Fill the page I'm on" size="lg">
            <Button ref={fillRef} size="lg" disabled={pending || busy} onClick={() => fill("current")} className={MAIN} title={`Shortcut: ${shortcutLabel(SHORTCUTS.fill)}`}>
              <Wand2 className={busy ? "animate-pulse" : ""} aria-hidden="true" />
              {busy ? "Filling…" : "2. Fill the page I'm on"}
              <ShortcutKey shortcut={SHORTCUTS.fill} onBrand />
            </Button>
          </Gated>
        </>
      ) : (
        <>
          <Gated feature="fill" label="Open and fill the form" size="lg">
            <Button size="lg" disabled={pending || busy} onClick={() => fill("open")} className={MAIN}>
              <Wand2 className={busy ? "animate-pulse" : ""} aria-hidden="true" />
              {busy ? "Filling…" : "Open and fill the form"}
            </Button>
          </Gated>
          {!closed && (
            <Button ref={fillRef} variant="outline" size="lg" disabled={pending || busy} onClick={() => fill("current")} title={`Shortcut: ${shortcutLabel(SHORTCUTS.fill)}`}>
              <MousePointerClick aria-hidden="true" />
              Fill the page I&apos;m on
              <ShortcutKey shortcut={SHORTCUTS.fill} />
            </Button>
          )}
          <OpenJobButton jobId={jobId} shortcut={SHORTCUTS.openWithoutFilling} />
        </>
      )}
      {targetId && (
        <Button variant="outline" size="lg" disabled={pending} onClick={() => start(async () => setGone(!(await showForm(targetId))))}>
          <AppWindow aria-hidden="true" />
          Show the form
        </Button>
      )}
      {gone && <span className="text-sm text-muted-foreground">That tab is closed. Open the form again.</span>}
    </div>
  );
}

/**
 * Opens the job's posting in a new tab of the apply browser, filling nothing: free, no Claude. "icon" is the
 * Review list's small button, which says what it does (or why it failed) in its tooltip.
 */
export function OpenJobButton({ jobId, variant = "full", label = "Open without filling", shortcut }: { jobId: number; variant?: "full" | "icon"; label?: string; shortcut?: Shortcut }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  useShortcut(shortcut ?? SHORTCUTS.openWithoutFilling, ref, !!shortcut && variant === "full");
  const open = () =>
    start(async () => {
      const failed = await openJob(jobId);
      setSaid(failed ? { ok: false, text: failed } : { ok: true, text: "Opened in the apply browser" });
      if (!failed) setTimeout(() => setSaid(null), 2500);
    });
  const Icon = said?.ok ? Check : ExternalLink;
  if (variant === "icon") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              disabled={pending}
              onClick={open}
              aria-label={said?.text ?? "Open in the apply browser, without filling"}
              className={cn("size-9 shrink-0 rounded-lg", said?.ok && "text-(--tone-green-fg)", said && !said.ok && "text-(--tone-red-fg)")}
            />
          }
        >
          <Icon className={pending ? "animate-pulse" : ""} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{said?.text ?? "Open in the apply browser, without filling"}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <>
      <Button ref={ref} variant="outline" size="lg" disabled={pending} onClick={open} title={shortcut ? `Shortcut: ${shortcutLabel(shortcut)}` : undefined}>
        <Icon className={pending ? "animate-pulse" : ""} aria-hidden="true" />
        {label}
        {shortcut && <ShortcutKey shortcut={shortcut} />}
      </Button>
      {said && <span className={cn("text-sm", said.ok ? "text-muted-foreground" : "text-(--tone-red-fg)")}>{said.text}</span>}
    </>
  );
}

/** Starts the apply browser, to sign in to job sites before filling. */
export function OpenBrowserButton() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={pending} onClick={() => start(async () => setError(await openApplyBrowser()))}>
        <AppWindow aria-hidden="true" />
        Open the apply browser
      </Button>
      <p role="status" className="text-sm text-(--tone-red-fg) empty:hidden">
        {error}
      </p>
    </div>
  );
}

/** Keeps an answer Claude wrote, so the next form gets it from your saved answers (green). */
export function SaveAnswerButton({ question, answer }: { question: string; answer: string }) {
  const [state, setState] = useState<"idle" | "saved" | "exists">("idle");
  const [pending, start] = useTransition();
  if (state !== "idle") {
    return (
      <span className="flex items-center gap-1 text-xs text-(--tone-green-fg)">
        <Check className="size-3.5" aria-hidden="true" />
        {state === "saved" ? "Saved to your answers" : "Already in your answers"}
      </span>
    );
  }
  return (
    <Button variant="ghost" size="xs" disabled={pending} onClick={() => start(async () => setState((await saveAnswer({ question, answer })) ? "saved" : "exists"))}>
      <BookmarkPlus aria-hidden="true" />
      Save to my answers
    </Button>
  );
}
