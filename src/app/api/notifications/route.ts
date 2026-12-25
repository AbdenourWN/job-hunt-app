import { connection } from "next/server";
import type { NewNotifications } from "@/components/notification-parts";
import { getDb } from "@/db/client";
import { latestNotificationId, listNotifications, notificationsAfter, unreadCount } from "@/db/notifications";
import { anyRunActive } from "@/db/runs";

/** How many the bell lists. */
const RECENT = 8;

/** How many are unread, the ones newer than ?after= for the pop-ups, and with ?recent=1 the latest for the bell. An open app tab asks every 15 seconds, every 3 while work goes on. */
export async function GET(request: Request) {
  await connection();
  const db = getDb();
  const asked = new URL(request.url).searchParams;
  const after = asked.get("after");
  const fresh = after !== null && Number.isInteger(Number(after)) ? notificationsAfter(db, Number(after)).map(({ id, kind, title, body, href }) => ({ id, kind, title, body, href })) : [];
  const recent = asked.has("recent") ? listNotifications(db, RECENT, 0).map(({ id, kind, title, body, href, createdAt, readAt }) => ({ id, kind, title, body, href, createdAt, readAt })) : undefined;
  const answer: NewNotifications = { unread: unreadCount(db), latest: latestNotificationId(db), busy: anyRunActive(db), fresh, recent };
  return Response.json(answer);
}
