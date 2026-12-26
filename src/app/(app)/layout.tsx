import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { GateSync } from "@/components/gates";
import { LiveRuns } from "@/components/live-runs";
import { NotificationBell } from "@/components/notification-bell";
import { NotificationWatcher } from "@/components/notification-parts";
import { Tour } from "@/components/tour/tour";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { usedTodayUsd } from "@/claude/limits";
import { getDb } from "@/db/client";
import { foundCount } from "@/db/companies";
import { jobCounts } from "@/db/inbox";
import { unreadCount } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import type { Feature } from "@/setup/checks";
import { closedFeatures } from "@/setup/gates";
import { FEATURE_LABELS } from "@/setup/guide";
import { activeTour, tourFacts } from "@/setup/tour-state";

/** The floating bell with its count, read when the page is asked for. */
async function BellWithCount() {
  await connection();
  return <NotificationBell unread={unreadCount(getDb())} />;
}

/** The menu with its counts, today's AI usage and what setup still keeps closed, read when the page is asked for. */
async function SidebarWithData() {
  await connection();
  const db = getDb();
  const counts = jobCounts(db, getSetting(db, "draftMinScore"));
  const gates = await closedFeatures(db);
  const closed = (Object.keys(gates) as Feature[]).map((f) => FEATURE_LABELS[f]);
  return (
    <>
      <GateSync closed={gates} />
      <AppSidebar data={{ best: counts.best, drafted: counts.drafted, applications: counts.applications, companies: foundCount(db), unread: unreadCount(db), closed, usedUsd: usedTodayUsd(db), capUsd: getSetting(db, "dailyCapUsd") }} />
    </>
  );
}

/** The page, or while the guided tour runs, its example pages instead (src/components/tour). */
async function PageOrTour({ children }: { children: ReactNode }) {
  await connection();
  const db = getDb();
  const tour = activeTour(db);
  if (!tour) return children;
  return (
    <Tour key={tour.startedAt} state={tour} facts={await tourFacts(db)}>
      {children}
    </Tour>
  );
}

/** The app's pages, with the menu, the bell and the work going on. The setup wizard has its own frame. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <Suspense fallback={<AppSidebar data={null} />}>
        <SidebarWithData />
      </Suspense>
      <SidebarInset className="min-w-0 bg-transparent">
        <header className="flex h-12 items-center gap-2 border-b bg-card/80 px-4 backdrop-blur md:hidden">
          <SidebarTrigger />
          <span className="font-heading text-sm font-semibold">Job Hunt</span>
        </header>
        <div className="mx-auto flex w-full max-w-[1400px] min-w-0 flex-1 flex-col gap-5 px-4 py-7 md:px-8">
          <Suspense fallback={<NotificationBell unread={0} />}>
            <BellWithCount />
          </Suspense>
          {/* Small, floating in the top-right corner (below the phone's top bar), so the page never moves under your mouse.
              Not over the tour's example pages. */}
          <section aria-label="Work going on and what's new" className="pointer-events-none fixed top-3 right-3 z-40 flex w-[min(320px,calc(100vw-1.5rem))] flex-col gap-1.5 max-md:top-14 [body:has([data-tour-scene])_&]:hidden">
            <LiveRuns />
            <NotificationWatcher />
          </section>
          <Suspense fallback={null}>
            <PageOrTour>{children}</PageOrTour>
          </Suspense>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
