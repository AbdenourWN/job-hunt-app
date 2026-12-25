"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { readAllNotifications, readNotification } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ListLink } from "@/components/list-memory";
import { useSidebar } from "@/components/ui/sidebar";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TONES } from "./bits";
import { KINDS, type RecentNotification } from "./notification-kinds";
import type { NewNotifications } from "./notification-parts";

/**
 * The bell floating at the top left on every page, with the unread count: it opens your latest notifications. It sits
 * in the sidebar's top corner beside the logo, so it covers nothing; on a phone, in the top bar.
 */
export function NotificationBell({ unread }: { unread: number }) {
  const router = useRouter();
  const sidebar = useSidebar();
  const [recent, setRecent] = useState<RecentNotification[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/notifications?recent=1", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setRecent(((await res.json()) as NewNotifications).recent ?? []);
    } catch {
      setFailed(true);
    }
  };
  const open = (n: RecentNotification) => {
    if (!n.readAt) void readNotification(n.id);
    router.push(n.href);
  };

  return (
    <div className={cn("fixed z-40", sidebar.isMobile ? "top-2 left-32" : sidebar.state === "collapsed" ? "top-3 left-[calc(var(--sidebar-width-icon)+0.5rem)]" : "top-4 left-[calc(var(--sidebar-width)-2.75rem)]")}>
      <DropdownMenu onOpenChange={(on) => void (on && load())}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              aria-label={unread ? `Notifications: ${unread} unread` : "Notifications"}
              className={cn("relative size-8 rounded-full bg-popover shadow-xl", unread > 0 && "shadow-[0_0_18px_-4px_var(--brand-2)] ring-1 ring-(--brand-1)/60")}
            />
          }
        >
          <Bell className="size-4" aria-hidden="true" />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] leading-none font-bold text-primary-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-[min(340px,calc(100vw-1.5rem))] max-h-[min(70vh,var(--available-height))]">
          {!recent && <p className="p-2.5 text-sm text-muted-foreground">{failed ? "Couldn't load them: try again." : "Loading…"}</p>}
          {recent?.length === 0 && <p className="p-2.5 text-sm text-muted-foreground">Nothing yet.</p>}
          {recent?.map((n) => {
            const { icon: Icon, tone } = KINDS[n.kind];
            return (
              <DropdownMenuItem key={n.id} onClick={() => open(n)} className="items-start gap-2 py-1.5">
                <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-md", TONES[tone])}>
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[13px] leading-snug break-words", n.readAt ? "text-foreground/80" : "font-semibold")}>{n.title}</span>
                  {n.body && <span className="line-clamp-1 text-xs break-all text-muted-foreground">{n.body}</span>}
                  <span className="block text-[11px] text-muted-foreground">{ago(n.createdAt)}</span>
                </span>
                {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" role="img" aria-label="Unread" />}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          {unread > 0 && (
            <DropdownMenuItem onClick={() => void readAllNotifications().then(load)}>
              <CheckCheck aria-hidden="true" />
              Mark all read
            </DropdownMenuItem>
          )}
          <DropdownMenuItem render={<ListLink href="/notifications" />}>
            <Bell aria-hidden="true" />
            See all notifications
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
