"use client";

/**
 * Keyboard shortcuts for a page's main buttons: a key clicks the button, so it does exactly what a click does, and
 * nothing while the button is disabled or gone. Keys that spend Claude usage or change a job ("Draft this", "Fill
 * the page I'm on", "Sent it myself") need Shift, so a stray key press can't trigger them. No key works while you
 * type in a field, while a dialog is open, or with Ctrl, Alt or Cmd held.
 */
import Link from "next/link";
import { useEffect, useRef, type ComponentProps, type RefObject } from "react";
import { Kbd } from "@/components/ui/kbd";
import { shortcutLabel, type Shortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

/** True while the key press belongs to something else: typing in a field, a dialog, or a browser shortcut. */
function busyElsewhere(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return true;
  const el = e.target instanceof HTMLElement ? e.target : null;
  if (el && (el.isContentEditable || el.closest("input, textarea, select, [role='combobox'], [role='listbox'], [role='menu']"))) return true;
  return !!document.querySelector("[role='dialog'], [role='alertdialog']");
}

/** Clicks the element when its shortcut is pressed. `enabled` false (or no element) does nothing. */
export function useShortcut(shortcut: Shortcut, ref: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (busyElsewhere(e) || e.key.toLowerCase() !== shortcut.key || e.shiftKey !== !!shortcut.shift) return;
      const el = ref.current;
      if (!el || (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute("aria-disabled") === "true") return;
      // Next keeps the page you came from in the DOM, hidden: its twin of this button must not fire too.
      if (!el.isConnected || !el.checkVisibility()) return;
      e.preventDefault();
      el.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut.key, shortcut.shift, ref, enabled]);
}

/** The key, shown inside its button so you learn it. `onBrand` is for the gradient buttons, where the muted badge would vanish. */
export function ShortcutKey({ shortcut, onBrand = false }: { shortcut: Shortcut; onBrand?: boolean }) {
  return (
    <Kbd aria-hidden="true" className={cn("ml-0.5 font-mono", onBrand ? "bg-white/20 text-current" : "bg-foreground/10 text-muted-foreground")}>
      {shortcut.shift && "⇧"}
      {shortcut.key.toUpperCase()}
    </Kbd>
  );
}

/** A link with a shortcut, for a server page: "Job page" on a draft. */
export function ShortcutLink({ shortcut, children, ...props }: ComponentProps<typeof Link> & { shortcut: Shortcut }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useShortcut(shortcut, ref);
  return (
    <Link ref={ref} title={`Shortcut: ${shortcutLabel(shortcut)}`} {...props}>
      {children}
      <ShortcutKey shortcut={shortcut} />
    </Link>
  );
}
