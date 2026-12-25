import { Bell, ChevronRight, SearchX } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyNote, PageHeader, PageLoading, Panel, stagger, TONES } from "@/components/bits";
import { FilterBar } from "@/components/job-actions";
import { KIND_LABELS, KINDS } from "@/components/notification-kinds";
import { DesktopPopups, MarkAllReadButton, NotificationLink } from "@/components/notification-parts";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/db/client";
import { countNotifications, listNotifications, notificationKinds, unreadCount, type Notification, type NotificationFilters } from "@/db/notifications";
import { NOTIFICATION_KINDS } from "@/db/schema";
import { ago, day, plural } from "@/lib/format";
import { clampPage, offsetOf } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import type { SortList } from "@/lib/sort";
import { cn } from "@/lib/utils";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const SORT: SortList = { list: "notifications", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { when: "desc", what: "asc" }, fallback: "when" };

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <Suspense fallback={<PageLoading title="Notifications" />}>
      <Notifications searchParams={searchParams} />
    </Suspense>
  );
}

function Row({ n, index }: { n: Notification; index: number }) {
  const { icon: Icon, tone } = KINDS[n.kind];
  const unread = !n.readAt;
  return (
    <TableRow className={cn("group/row relative animate-rise", unread && "bg-(--brand-1)/5")} style={stagger(index)}>
      <TableCell className="w-14 py-2.5 pl-4">
        <span className={cn("grid size-9 place-items-center rounded-lg", TONES[tone])}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </TableCell>
      <TableCell className="whitespace-normal">
        {/* The link stretches over the whole row. */}
        <NotificationLink id={n.id} href={n.href} unread={unread} className={cn("block leading-snug break-words outline-none transition-colors after:absolute after:inset-0 group-hover/row:text-primary focus-visible:underline", unread ? "font-semibold" : "font-medium text-foreground/80")}>
          {n.title}
        </NotificationLink>
        {n.body && <p className="mt-0.5 line-clamp-2 text-[13px] break-words text-muted-foreground">{n.body}</p>}
      </TableCell>
      <TableCell className="w-32 text-muted-foreground" title={day(n.createdAt)}>
        {ago(n.createdAt)}
      </TableCell>
      <TableCell className="w-12 pr-4">
        <span className="flex items-center justify-end gap-2.5">
          {unread && <span className="size-2 shrink-0 rounded-full bg-brand shadow-[0_0_8px_var(--brand-2)]" role="img" aria-label="Unread" />}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/row:translate-x-0.5" aria-hidden="true" />
        </span>
      </TableCell>
    </TableRow>
  );
}

async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const unread = unreadCount(db);
  const filters: NotificationFilters = {
    q: one(params.q).trim() || undefined,
    kind: NOTIFICATION_KINDS.find((k) => k === one(params.kind)),
    read: one(params.read) === "unread" || one(params.read) === "read" ? (one(params.read) as NotificationFilters["read"]) : undefined,
  };
  const filtered = !!(filters.q || filters.kind || filters.read);
  const kinds = notificationKinds(db);
  const sort = await askedSort(params, SORT);
  const info = clampPage(countNotifications(db, filters), await askedPage(params, { list: "notifications", pageParam: "page", perParam: "per" }));
  const rows = listNotifications(db, info.per, offsetOf(info), filters, sort);

  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${plural(unread, "new one")} to look at. Each one takes you where it happened.` : "You've seen everything. Each one takes you where it happened."}
        actions={unread ? <MarkAllReadButton /> : null}
      />
      <Panel title="Desktop pop-ups" description="Your browser also shows each new notification outside the page, within about 15 seconds. Inside the app they always pop up.">
        <DesktopPopups />
      </Panel>
      <FilterBar
        path="/notifications"
        q={filters.q ?? ""}
        keep={["per", "sort", "dir"]}
        searching="notifications"
        selects={[
          {
            name: "kind",
            label: "What about",
            value: filters.kind ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Anything" }, ...NOTIFICATION_KINDS.filter((k) => kinds[k]).map((k) => ({ value: k, label: `${KIND_LABELS[k]} (${kinds[k]})` }))],
          },
          {
            name: "read",
            label: "Read or not",
            value: filters.read ?? "",
            emptyValue: "",
            options: [
              { value: "", label: "Read and unread" },
              { value: "unread", label: "Unread" },
              { value: "read", label: "Read" },
            ],
          },
        ]}
      />
      {rows.length ? (
        <Panel flush className="pb-1">
          <Table className="min-w-[560px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">
                  <span className="sr-only">Kind</span>
                </TableHead>
                <SortHead sort={sort} column="what">
                  What
                </SortHead>
                <SortHead sort={sort} column="when">
                  When
                </SortHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n, i) => (
                <Row key={n.id} n={n} index={i} />
              ))}
            </TableBody>
          </Table>
          <Pager info={info} className="px-4 pt-3 pb-2" />
        </Panel>
      ) : filtered ? (
        <EmptyNote title="No notification matches these filters" icon={SearchX}>
          Clear a filter to see more.
        </EmptyNote>
      ) : (
        <EmptyNote title="Nothing yet" icon={Bell}>
          New jobs, 70+ fits, drafts ready, Gmail replies, filled forms and anything that went wrong land here.
        </EmptyNote>
      )}
    </>
  );
}
