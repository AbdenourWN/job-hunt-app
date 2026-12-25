/** The apply browser through Playwright: connecting to it and finding its tabs. Only the worker uses these. */
import { chromium, type Browser, type Page } from "playwright-core";
import { applyPort, startBrowser } from "./browser";

const base = (port: number) => `http://127.0.0.1:${port}`;

/** Connects to the browser running on this port. Closing the connection later leaves the browser and its tabs open. */
export function connect(port: number): Promise<Browser> {
  return chromium.connectOverCDP(base(port), { timeout: 10_000 });
}

/** A new connection to the apply browser, started first if it's closed. Whoever connects closes it. */
export async function applyBrowser(): Promise<Browser> {
  return connect(await startBrowser());
}

/** A tab's id in the browser, which stays the same while it is open: how the app finds a form again. */
export async function targetIdOf(page: Page): Promise<string> {
  const session = await page.context().newCDPSession(page);
  try {
    const { targetInfo } = (await session.send("Target.getTargetInfo")) as { targetInfo: { targetId: string } };
    return targetInfo.targetId;
  } finally {
    await session.detach();
  }
}

/** The open tab with this id, if it is still open. */
export async function pageById(browser: Browser, targetId: string): Promise<Page | null> {
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    if ((await targetIdOf(page).catch(() => null)) === targetId) return page;
  }
  return null;
}

/**
 * The tab you're looking at: the web page you showed last, which the browser lists first. The pages can't tell
 * us themselves: over this connection Playwright makes every tab say it has focus. Null when there is none.
 */
export async function currentPage(browser: Browser, port = applyPort()): Promise<Page | null> {
  if (!port) return null;
  const res = await fetch(`${base(port)}/json/list`, { signal: AbortSignal.timeout(1500) });
  const tabs = (await res.json()) as { id: string; type: string; url: string }[];
  const shown = tabs.find((t) => t.type === "page" && /^https?:/.test(t.url));
  return shown ? pageById(browser, shown.id) : null;
}
