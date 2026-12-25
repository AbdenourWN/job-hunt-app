"use client";

import { BellOff, BellRing, CheckCheck, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { readAllNotifications, readNotification } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { popupState, seenThrough, setSeenThrough, showPopup, subscribePopups, testPopup, turnPopupsOff, turnPopupsOn, type PopupState } from "@/lib/popups";
import { cn } from "@/lib/utils";
import { TONES } from "./bits";
import { KINDS, popupItems, type NewNotification, type PopupItem, type RecentNotification } from "./notification-kinds";

/** What /api/notifications answers. */
export interface NewNotifications {
  unread: number;
  latest: number;
  /** A run is queued or running: more may come soon. */
  busy: boolean;
  fresh: NewNotification[];
  /** Your latest, when asked with ?recent=1: what the bell lists. */
  recent?: RecentNotification[];
}

const LOOK_EVERY_MS = 15_000;
const LOOK_WHILE_BUSY_MS = 3_000;
/** How long a pop-up inside the app stays, and how many show at once. */
const TOAST_MS = 12_000;
const MOST_TOASTS = 3;

/** A new notification inside the app: pressing it opens where it happened. It goes away by itself. */
function Toast({ item, open, dismiss }: { item: PopupItem; open: (item: PopupItem) => void; dismiss: (key: string) => void }) {
  const { icon: Icon, tone } = KINDS[item.kind];
  useEffect(() => {
    const timer = setTimeout(() => dismiss(item.key), TOAST_MS);
    return () => clearTimeout(timer);
  }, [item.key, dismiss]);
  return (
    <div role="status" className="pointer-events-auto relative animate-in rounded-lg bg-popover text-xs shadow-xl ring-1 ring-(--brand-1)/45 transition-colors duration-300 fade-in slide-in-from-top-2 hover:bg-muted">
      <button type="button" onClick={() => open(item)} className="flex w-full items-start gap-2 rounded-lg py-2 pr-7 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <span className={cn("grid size-6 shrink-0 place-items-center rounded-md", TONES[tone])}>
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block leading-snug font-semibold break-words">{item.title}</span>
          {item.body && <span className="line-clamp-2 break-words text-muted-foreground">{item.body}</span>}
        </span>
      </button>
      <button type="button" aria-label="Dismiss" onClick={() => dismiss(item.key)} className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Keeps an open tab up to date, on every page: it looks every 15 seconds (every 3 while work goes on), refreshes the
 * menu's count when it changed, pops up what is new inside the app, and as desktop pop-ups when they're on. What came
 * while no tab was open pops up when you next open the app. The first time, nothing does: there's no pile of old ones.
 */
export function NotificationWatcher() {
  const router = useRouter();
  const [toasts, setToasts] = useState<PopupItem[]>([]);
  const dismiss = useCallback((key: string) => setToasts((all) => all.filter((t) => t.key !== key)), []);
  const open = useCallback(
    (item: PopupItem) => {
      dismiss(item.key);
      if (item.id) void readNotification(item.id);
      router.push(item.href);
    },
    [dismiss, router],
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The unread count at the last look; null before the first.
    let unread: number | null = null;
    let gone = false;
    const look = async () => {
      clearTimeout(timer);
      const seen = seenThrough();
      let next: NewNotifications | null = null;
      try {
        const res = await fetch(`/api/notifications${seen === null ? "" : `?after=${seen}`}`, { cache: "no-store" });
        if (res.ok) next = await res.json();
      } catch {
        // The web app restarting: try again at the next turn.
      }
      if (gone) return;
      if (next) {
        if (unread !== null && next.unread !== unread) router.refresh();
        unread = next.unread;
        const items = popupItems(next.fresh);
        if (items.length) setToasts((all) => [...all, ...items].slice(-MOST_TOASTS));
        // Off, they still count as dealt with: turning pop-ups on later doesn't bring back a pile of old ones.
        if (popupState() === "on") for (const item of items) showPopup({ title: item.title, body: item.body, tag: `jh-${item.key}`, onClick: () => open(item) });
        setSeenThrough(next.latest);
      }
      timer = setTimeout(look, next?.busy ? LOOK_WHILE_BUSY_MS : LOOK_EVERY_MS);
    };
    void look();
    // A button just queued work: look now, and more often from here.
    window.addEventListener("runs-changed", look);
    return () => {
      gone = true;
      clearTimeout(timer);
      window.removeEventListener("runs-changed", look);
    };
  }, [router, open]);

  return toasts.map((item) => <Toast key={item.key} item={item} open={open} dismiss={dismiss} />);
}

const serverState = (): PopupState => "loading";

/** Desktop pop-ups: turn them on (the browser asks once), off, or test them. */
export function DesktopPopups() {
  const state = useSyncExternalStore(subscribePopups, popupState, serverState);
  if (state === "loading") return <p className="text-sm text-muted-foreground">Looking at your browser…</p>;
  if (state === "unsupported") return <p className="text-sm text-muted-foreground">This browser can&apos;t show desktop pop-ups.</p>;
  if (state === "blocked") {
    return (
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <BellOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Your browser blocks pop-ups from this app. Allow Notifications for it in the site settings (the icon left of the address), then reload.</span>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <Label className="cursor-pointer">
        <Switch checked={state === "on"} onCheckedChange={(on) => (on ? void turnPopupsOn() : turnPopupsOff())} />
        {state === "on" ? "On" : "Off"}
      </Label>
      {state === "on" && (
        <Button variant="outline" size="sm" onClick={testPopup}>
          <Send aria-hidden="true" />
          Send a test
        </Button>
      )}
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <BellRing className="size-3.5 shrink-0" aria-hidden="true" />
        Only while an app tab is open, even in the background. Windows&apos; Do not disturb hides them.
      </p>
    </div>
  );
}

/** A notification's row: opens its page, marked read. Ctrl-click opens a tab and leaves it unread. */
export function NotificationLink({ id, href, unread, className, children }: { id: number; href: string; unread: boolean; className?: string; children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Link
      href={href}
      className={cn(className, pending && "opacity-70")}
      onClick={(e) => {
        if (!unread || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        start(async () => {
          await readNotification(id);
          router.push(href);
        });
      }}
    >
      {children}
    </Link>
  );
}

export function MarkAllReadButton() {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="lg" disabled={pending} onClick={() => start(() => readAllNotifications())}>
      <CheckCheck aria-hidden="true" />
      Mark all read
    </Button>
  );
}
