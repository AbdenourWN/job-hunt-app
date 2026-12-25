/** How notifications look and group, shared by the Notifications page and the pop-ups. */
import { Bell, Building2, FileText, Inbox, Mail, Sparkles, TriangleAlert, UserRound, UserSearch, Wand2, type LucideIcon } from "lucide-react";
import type { NotificationKind } from "@/db/schema";
import type { Tone } from "./bits";

/** A new notification as the pop-ups get it. */
export interface NewNotification {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string;
}

/** One of your latest, as the bell lists it. */
export interface RecentNotification extends NewNotification {
  createdAt: string;
  readAt: string | null;
}

/** One pop-up: a notification, or several in one ("many"), which has no id of its own to mark read. */
export interface PopupItem {
  key: string;
  id?: number;
  kind: NotificationKind | "many";
  title: string;
  body: string | null;
  href: string;
}

export const KINDS: Record<PopupItem["kind"], { icon: LucideIcon; tone: Tone }> = {
  jobs: { icon: Inbox, tone: "blue" },
  fits: { icon: Sparkles, tone: "green" },
  drafts: { icon: FileText, tone: "violet" },
  mail: { icon: Mail, tone: "orange" },
  form: { icon: Wand2, tone: "gray" },
  problem: { icon: TriangleAlert, tone: "red" },
  contacts: { icon: UserSearch, tone: "blue" },
  companies: { icon: Building2, tone: "violet" },
  profile: { icon: UserRound, tone: "blue" },
  many: { icon: Bell, tone: "violet" },
};

/** The kinds as the filter names them. */
export const KIND_LABELS: Record<NotificationKind, string> = { jobs: "New jobs", fits: "High scores", drafts: "Drafts", mail: "Gmail", form: "Forms", problem: "Problems", contacts: "Contacts", companies: "Companies", profile: "Profile" };

/** More new ones than this at once become one pop-up, so a pile of them doesn't fill your screen. */
const MOST_POPUPS = 3;

/** The pop-ups for these new notifications. */
export function popupItems(fresh: NewNotification[]): PopupItem[] {
  const last = fresh.at(-1);
  if (last && fresh.length > MOST_POPUPS) return [{ key: `many-${last.id}`, kind: "many", title: `${fresh.length} new notifications`, body: last.title, href: "/notifications" }];
  return fresh.map((n) => ({ ...n, key: String(n.id) }));
}
