import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { countNotifications, latestNotificationId, linkedInStopped, listNotifications, markAllRead, markRead, notificationKinds, notificationsAfter, notify, unreadCount } from "@/db/notifications";
import { finishRun, queueRun, takeNextRun } from "@/db/runs";
import { notifications } from "@/db/schema";
import { AUTO_TASKS, getSetting, setSetting } from "@/db/settings";
import { popupItems } from "@/components/notification-kinds";
import { MustWait } from "@/lib/must-wait";
import { tick, type Handler } from "./loop";
import { FRESHNESS_EVERY_HOURS, queueCollect, queueDue, queueFreshness, queueGmailCheck } from "./schedule";

let db: AppDb;
const all = () => db.select().from(notifications).all();

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
});

describe("notifications", () => {
  const add = (title: string, key?: string) => notify(db, { kind: "jobs", title, href: "/", key });

  it("start unread, and read one by one or all at once", () => {
    add("One");
    add("Two");
    add("Three");
    expect(unreadCount(db)).toBe(3);
    const [third] = listNotifications(db, 1, 0);
    expect(third.title).toBe("Three");
    markRead(db, third.id);
    expect(unreadCount(db)).toBe(2);
    markAllRead(db);
    expect(unreadCount(db)).toBe(0);
    expect(countNotifications(db)).toBe(3);
  });

  it("come once for a key, however often it is said", () => {
    expect(add("LinkedIn stopped", "linkedin")).toBe(true);
    expect(add("LinkedIn stopped again", "linkedin")).toBe(false);
    expect(add("A new job")).toBe(true);
    expect(add("A new job")).toBe(true);
    linkedInStopped(db, "First");
    linkedInStopped(db, "Second");
    expect(all().map((n) => n.body ?? n.title)).toEqual(["LinkedIn stopped", "A new job", "A new job", "First"]);
  });

  it("tell an open tab what came after the last it saw, oldest first, and page newest first", () => {
    expect(latestNotificationId(db)).toBe(0);
    for (const title of ["One", "Two", "Three"]) add(title);
    const [first] = all();
    expect(notificationsAfter(db, first.id).map((n) => n.title)).toEqual(["Two", "Three"]);
    expect(notificationsAfter(db, latestNotificationId(db))).toEqual([]);
    expect(listNotifications(db, 2, 1).map((n) => n.title)).toEqual(["Two", "One"]);
  });
});

describe("filtering notifications", () => {
  it("finds them by words in the title or text, by kind, and read or unread, and counts what matches", () => {
    notify(db, { kind: "drafts", title: "Draft ready: Backend Developer", body: "Acme · 2 flags to look at", href: "/jobs/1" });
    notify(db, { kind: "mail", title: "Globex: an interview", body: "A first call on 12 November", href: "/jobs/2" });
    notify(db, { kind: "drafts", title: "Draft ready: Frontend Developer", href: "/jobs/3" });
    const titles = (filters: Parameters<typeof listNotifications>[3]) => listNotifications(db, 25, 0, filters).map((n) => n.title);

    expect(titles({ q: "ACME backend" })).toEqual(["Draft ready: Backend Developer"]);
    expect(titles({ q: "november" })).toEqual(["Globex: an interview"]);
    expect(titles({ q: "100%" })).toEqual([]);
    expect(titles({ kind: "drafts" })).toEqual(["Draft ready: Frontend Developer", "Draft ready: Backend Developer"]);
    markRead(db, all()[1].id);
    expect(titles({ read: "read" })).toEqual(["Globex: an interview"]);
    expect(countNotifications(db, { read: "unread" })).toBe(2);
    expect(countNotifications(db, { read: "unread", kind: "mail" })).toBe(0);
    expect(notificationKinds(db)).toEqual({ drafts: 2, mail: 1 });
  });
});

describe("the pop-ups for new notifications", () => {
  const fresh = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: "drafts" as const, title: `Draft ${i + 1}`, body: null, href: `/jobs/${i + 1}` }));

  it("show each one, up to three, opening its own page", () => {
    expect(popupItems(fresh(3)).map((p) => [p.id, p.href])).toEqual([[1, "/jobs/1"], [2, "/jobs/2"], [3, "/jobs/3"]]);
    expect(popupItems([])).toEqual([]);
  });

  it("become one when more come at once, opening the list", () => {
    expect(popupItems(fresh(4))).toEqual([{ key: "many-4", kind: "many", title: "4 new notifications", body: "Draft 4", href: "/notifications" }]);
  });
});

describe("a run that can't go on", () => {
  const failing: Record<string, Handler> = {
    collect: async () => {
      throw new Error("The job site did not answer");
    },
    mail: async () => {
      throw new Error("Google no longer takes the Gmail connection: reconnect it in Settings → Email.");
    },
  };

  it("notifies when it fails, saying why and where to act", async () => {
    queueRun(db, "collect");
    await tick(db, failing);
    expect(all()).toMatchObject([{ kind: "problem", title: "Collecting jobs failed", body: "The job site did not answer", href: "/activity", readAt: null }]);
  });

  it("opens the job when a form or one job's draft failed", async () => {
    const broken: Handler = async () => {
      throw new Error("It broke");
    };
    queueRun(db, "fill", { draftId: 7 });
    await tick(db, { fill: broken });
    queueRun(db, "draft", { jobIds: [12] });
    await tick(db, { draft: broken });
    queueRun(db, "draft", { jobIds: [12, 13] });
    await tick(db, { draft: broken });
    expect(all().map((n) => n.href)).toEqual(["/review/7", "/jobs/12", "/activity"]);
  });

  it("notifies once a day when a Gmail check fails, since they repeat by themselves", async () => {
    for (let i = 0; i < 3; i++) {
      queueRun(db, "mail");
      await tick(db, failing);
    }
    expect(all()).toMatchObject([{ title: "Checking Gmail failed", href: "/settings?tab=gmail" }]);
  });

  it("notifies once when it has to wait for the cap, however often it wakes up and waits again", async () => {
    const until = new Date(Date.now() + 3_600_000);
    const capped: Record<string, Handler> = {
      fit: async () => {
        throw new MustWait("Today's Claude cap is reached", until);
      },
    };
    queueRun(db, "fit");
    await tick(db, capped);
    db.$client.prepare("update runs set wait_until = null").run();
    await tick(db, capped);
    expect(all()).toMatchObject([{ kind: "problem", title: "Today's Claude cap is reached", href: "/activity" }]);
    expect(all()[0].body).toMatch(/^Fit check carries on at \d\d:\d\d\.$/);
  });
});

describe("the automatic Gmail check", () => {
  const connect = (over: { expired?: boolean } = {}) => setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: "2026-11-01T00:00:00.000Z", ...over });
  const hoursAfter = (iso: string, hours: number) => new Date(new Date(iso).getTime() + hours * 3_600_000);
  /** A check that ended, as if pressed or queued earlier. */
  function ended() {
    const id = queueRun(db, "mail");
    takeNextRun(db);
    finishRun(db, id, "done", "No new emails about your applications");
    return new Date().toISOString();
  }

  it("queues the first check as soon as Gmail is connected, then one every period", () => {
    expect(queueGmailCheck(db)).toBeNull();
    connect();
    expect(queueGmailCheck(db)).toEqual(expect.any(Number));
    takeNextRun(db);
    expect(queueGmailCheck(db)).toBeNull(); // Running: no second one.
    db.$client.prepare("delete from runs").run();

    const last = ended();
    expect(queueGmailCheck(db, hoursAfter(last, 2.9))).toBeNull();
    expect(queueGmailCheck(db, hoursAfter(last, 3))).toEqual(expect.any(Number));
    expect(queueGmailCheck(db, hoursAfter(last, 3))).toBeNull(); // Queued: no second one.
  });

  it("follows the period you pick, and stops when you switch it off", () => {
    connect();
    const last = ended();
    setSetting(db, "gmailEveryHours", 12);
    expect(queueGmailCheck(db, hoursAfter(last, 11))).toBeNull();
    setSetting(db, "autoTasks", { ...getSetting(db, "autoTasks"), mail: false });
    expect(queueGmailCheck(db, hoursAfter(last, 1000))).toBeNull();
    setSetting(db, "autoTasks", { ...getSetting(db, "autoTasks"), mail: true });
    setSetting(db, "gmailEveryHours", 1);
    expect(queueGmailCheck(db, hoursAfter(last, 1))).toEqual(expect.any(Number));
  });

  it("waits for Reconnect once Google stops taking the connection", () => {
    connect({ expired: true });
    expect(queueGmailCheck(db)).toBeNull();
  });
});

describe("the automatic collect", () => {
  const hoursAfter = (iso: string, hours: number) => new Date(new Date(iso).getTime() + hours * 3_600_000);
  function ended() {
    const id = queueRun(db, "collect");
    takeNextRun(db);
    finishRun(db, id, "done", "1 new job (1 found)");
    return new Date().toISOString();
  }

  it("runs at once when there never was one, then every 6 hours, nights included", () => {
    expect(queueCollect(db)).toEqual(expect.any(Number));
    expect(queueCollect(db)).toBeNull(); // Queued: no second one.
    db.$client.prepare("delete from runs").run();

    const last = ended();
    expect(queueCollect(db, hoursAfter(last, 5.9))).toBeNull();
    expect(queueCollect(db, hoursAfter(last, 6))).toEqual(expect.any(Number));
  });

  it("follows the period you pick, and stops when you switch it off", () => {
    const last = ended();
    setSetting(db, "collectEveryHours", 24);
    expect(queueCollect(db, hoursAfter(last, 23))).toBeNull();
    expect(queueCollect(db, hoursAfter(last, 24))).toEqual(expect.any(Number));
    db.$client.prepare("delete from runs where status = 'queued'").run();
    setSetting(db, "autoTasks", { ...getSetting(db, "autoTasks"), collect: false });
    expect(queueCollect(db, hoursAfter(last, 1000))).toBeNull();
  });

  it("takes an old Never (0) from before the switches as the default period", () => {
    const last = ended();
    setSetting(db, "collectEveryHours", 0);
    expect(queueCollect(db, hoursAfter(last, 5))).toBeNull();
    expect(queueCollect(db, hoursAfter(last, 6))).toEqual(expect.any(Number));
  });

  it("counts a collect you pressed as the last one, and comes with the Gmail check when both are due", () => {
    setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: "2026-11-01T00:00:00.000Z" });
    const last = ended();
    queueDue(db, hoursAfter(last, 1));
    // The freshness check never ran: it comes too.
    expect(db.$client.prepare("select kind from runs where status = 'queued' order by id").all()).toEqual([{ kind: "mail" }, { kind: "freshness" }]);
    db.$client.prepare("delete from runs where status = 'queued'").run();
    queueDue(db, hoursAfter(last, 7));
    expect(db.$client.prepare("select kind from runs where status = 'queued' order by id").all()).toEqual([{ kind: "collect" }, { kind: "mail" }, { kind: "freshness" }]);
  });
});

describe("the automatic tasks' switches", () => {
  it("are all off until you switch one on: nothing is queued by itself", () => {
    setSetting(db, "autoTasks", {});
    setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: "2026-11-01T00:00:00.000Z" });
    queueDue(db);
    expect(db.$client.prepare("select kind from runs").all()).toEqual([]);
  });

  it("each starts only its own task", () => {
    setSetting(db, "autoTasks", { freshness: true });
    setSetting(db, "gmail", { refreshToken: "rt", email: "test.person@example.com", connectedAt: "2026-11-01T00:00:00.000Z" });
    queueDue(db);
    expect(db.$client.prepare("select kind from runs").all()).toEqual([{ kind: "freshness" }]);
  });
});

describe("the automatic freshness check", () => {
  it("runs at once when there never was one, then once a day", () => {
    const first = queueFreshness(db);
    expect(first).toEqual(expect.any(Number));
    expect(queueFreshness(db)).toBeNull();
    takeNextRun(db);
    finishRun(db, first!, "done", "No jobs due a look");
    const at = Date.now();
    expect(queueFreshness(db, new Date(at + (FRESHNESS_EVERY_HOURS - 1) * 3_600_000))).toBeNull();
    expect(queueFreshness(db, new Date(at + FRESHNESS_EVERY_HOURS * 3_600_000 + 60_000))).toEqual(expect.any(Number));
  });
});
