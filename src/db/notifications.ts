/**
 * The notifications table's rules: the worker writes one when something new needs you, the screens list them and
 * mark them read, and an open app tab shows the new ones as desktop pop-ups.
 */
import { and, asc, desc, eq, gt, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { SortInfo } from "@/lib/sort";
import type { AppDb } from "./client";
import { notifications, type NotificationKind } from "./schema";

export type Notification = typeof notifications.$inferSelect;

const now = () => new Date().toISOString();

/** Today in your clock, for what may notify once a day: "2026-11-05". */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Writes a notification. With a `key` that was used before it writes nothing and returns false. */
export function notify(db: AppDb, n: { kind: NotificationKind; title: string; body?: string | null; href: string; key?: string }): boolean {
  return db.insert(notifications).values(n).onConflictDoNothing({ target: notifications.key }).run().changes > 0;
}

/** LinkedIn wants the app to stop. Once a day is enough: every collect would say it again. */
export const linkedInStopped = (db: AppDb, body: string) =>
  notify(db, { kind: "problem", title: "LinkedIn asked the app to stop", body, href: "/activity", key: `linkedin:${localDay()}` });

export const unreadCount = (db: AppDb) => db.select({ n: sql<number>`count(*)` }).from(notifications).where(isNull(notifications.readAt)).get()!.n;

/** The Notifications page's filters, from its address (?q=&kind=&read=). */
export interface NotificationFilters {
  /** Words in the title or the text. */
  q?: string;
  kind?: NotificationKind;
  read?: "unread" | "read";
}

function matching({ q, kind, read }: NotificationFilters): SQL | undefined {
  const words = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return and(
    kind ? eq(notifications.kind, kind) : undefined,
    read === "unread" ? isNull(notifications.readAt) : read === "read" ? isNotNull(notifications.readAt) : undefined,
    ...words.map((w) => sql`instr(lower(${notifications.title} || ' ' || coalesce(${notifications.body}, '')), ${w}) > 0`),
  );
}

export const countNotifications = (db: AppDb, filters: NotificationFilters = {}) => db.select({ n: sql<number>`count(*)` }).from(notifications).where(matching(filters)).get()!.n;

/** How many there are of each kind, for the filter. */
export function notificationKinds(db: AppDb): Partial<Record<NotificationKind, number>> {
  const rows = db.select({ kind: notifications.kind, n: sql<number>`count(*)` }).from(notifications).groupBy(notifications.kind).all();
  return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
}

/** One page of them, newest first unless asked otherwise. */
export function listNotifications(db: AppDb, limit: number, offset: number, filters: NotificationFilters = {}, sort: Pick<SortInfo, "key" | "dir"> = { key: "when", dir: "desc" }): Notification[] {
  const way = sort.dir === "asc" ? asc : desc;
  const order = sort.key === "what" ? [way(sql`lower(${notifications.title})`), desc(notifications.id)] : [way(notifications.id)];
  return db.select().from(notifications).where(matching(filters)).orderBy(...order).limit(limit).offset(offset).all();
}

/** The newest one's id, 0 when there are none: where an app tab starts looking from. */
export const latestNotificationId = (db: AppDb) => db.select({ id: sql<number>`coalesce(max(${notifications.id}), 0)` }).from(notifications).get()!.id;

/** The ones written after this id, oldest first. */
export function notificationsAfter(db: AppDb, id: number, limit = 20): Notification[] {
  return db.select().from(notifications).where(gt(notifications.id, id)).orderBy(asc(notifications.id)).limit(limit).all();
}

export function markRead(db: AppDb, id: number) {
  db.update(notifications)
    .set({ readAt: now() })
    .where(and(eq(notifications.id, id), isNull(notifications.readAt)))
    .run();
}

export function markAllRead(db: AppDb) {
  db.update(notifications).set({ readAt: now() }).where(isNull(notifications.readAt)).run();
}
