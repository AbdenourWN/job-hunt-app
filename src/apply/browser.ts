/**
 * The apply browser: a Chromium browser (your default one, or the one picked in Settings, Browser) with a profile
 * of its own in data/, so your job-site sign-ins live apart from your everyday browsing, which the app never
 * touches. It runs beside your everyday browser, and the app reaches it through Chromium's debugging port, which
 * listens on 127.0.0.1 only. While it runs, any program on this computer could drive it through that port: one
 * more reason it has its own profile. (Chrome 136 and later allow that port only with a profile folder other
 * than the default one, which this always is.)
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getDb } from "@/db/client";
import { getSetting } from "@/db/settings";
import { defaultBrowser, findBrowsers, resolveBrowser, type ApplyBrowser } from "./browsers";

/** The browser the app uses now, from your choice in Settings, Browser. Throws, worded for you, when there's none. */
export function currentBrowser(): ApplyBrowser {
  // JOB_HUNT_BROWSER wins over the setting, so the database isn't even opened (the tests set it).
  const choice = process.env.JOB_HUNT_BROWSER ? ({ choice: "auto", path: null } as const) : getSetting(getDb(), "applyBrowser");
  return resolveBrowser(choice, findBrowsers(), defaultBrowser());
}

/** The current browser's profile folder, or null when no browser can be used. */
function currentProfile(): string | null {
  try {
    return currentBrowser().profile;
  } catch {
    return null;
  }
}

/**
 * Its port is whichever free one the browser picks as it starts, which it writes in its profile's DevToolsActivePort.
 * Not a fixed one: Windows reserves blocks of ports for Hyper-V and WSL and moves them at every reboot, and the
 * old 9350 fell in one, so the browser opened without its port. JOB_HUNT_APPLY_PORT fixes one instead.
 */
const FIXED_PORT = () => Number(process.env.JOB_HUNT_APPLY_PORT) || null;

/** What the browser wrote when its port opened: the port, and its own address there. Null when there is none. */
function written(profile: string | null): { port: number; browser: string } | null {
  if (!profile) return null;
  try {
    const [port, browser] = readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/);
    const n = Number(port);
    return Number.isInteger(n) && n > 0 && browser ? { port: n, browser } : null;
  } catch {
    return null;
  }
}

/** The apply browser's port as it last wrote it (it may have closed since), or JOB_HUNT_APPLY_PORT. */
export const applyPort = (profile: string | null = currentProfile()): number | null => FIXED_PORT() ?? written(profile)?.port ?? null;

const base = (port: number) => `http://127.0.0.1:${port}`;

export interface BrowserStatus {
  running: boolean;
  port: number | null;
  /** "Chrome/157…": Brave, Edge and the others answer as Chrome. */
  version: string | null;
}
const DOWN: BrowserStatus = { running: false, port: null, version: null };

/**
 * Whether the apply browser answers, on which port, and as what. Given no port, it takes the one the browser wrote,
 * and only if the browser answering there is the one that wrote it: once it closes, another program can get
 * that port.
 */
export async function browserStatus(port?: number, profile: string | null = currentProfile()): Promise<BrowserStatus> {
  const fixed = port ?? FIXED_PORT();
  const at = fixed ? { port: fixed, browser: null } : written(profile);
  if (!at) return DOWN;
  try {
    const res = await fetch(`${base(at.port)}/json/version`, { signal: AbortSignal.timeout(1500) });
    const info = (await res.json()) as { Browser?: string; webSocketDebuggerUrl?: string };
    if (at.browser && !info.webSocketDebuggerUrl?.endsWith(at.browser)) return DOWN;
    return { running: true, port: at.port, version: info.Browser ?? null };
  } catch {
    return DOWN;
  }
}

/** The arguments that start it: its own profile, a port on 127.0.0.1 only (0: the browser picks), no first-run questions. */
export function browserArgs(profile: string, port: number, extra: string[] = []): string[] {
  return [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check", ...extra];
}

/** A first start with a new profile can be slow on a busy or older computer. */
const START_WAIT_MS = 30_000;

/**
 * Starts the apply browser unless it already runs, waits for its port and returns it. It runs on its own:
 * closing the app or restarting the worker leaves it open, with your sign-ins and tabs.
 */
export async function startBrowser(opts: { port?: number; profile?: string; exe?: string; extra?: string[] } = {}): Promise<number> {
  // A browser already answering on the port asked for is used as it is, whichever it is.
  if (opts.port && (await browserStatus(opts.port, null)).port) return opts.port;
  // A test passes its own program and profile; the app uses the browser picked in Settings, Browser.
  const chosen = opts.exe && opts.profile ? null : currentBrowser();
  const profile = opts.profile ?? chosen!.profile;
  const now = await browserStatus(opts.port, profile);
  if (now.port) return now.port;
  const exe = opts.exe ?? chosen!.exe;
  mkdirSync(profile, { recursive: true });
  spawn(/* turbopackIgnore: true */ exe, browserArgs(profile, opts.port ?? FIXED_PORT() ?? 0, opts.extra), { detached: true, stdio: "ignore" }).unref();
  for (const until = Date.now() + START_WAIT_MS; Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, 250));
    const status = await browserStatus(opts.port, profile);
    if (status.port) return status.port;
  }
  // An apply browser opened some other way (or before a reboot moved the ports) takes the new window itself, without a port.
  throw new Error(`${chosen?.name ?? "The browser"} started but its debugging port didn't answer within ${START_WAIT_MS / 1000} seconds. If the apply browser was already open, close it and try again.`);
}

/**
 * Opens a web page in a new tab of the apply browser, starting it first if it's closed, without connecting:
 * one request to the port. Returns the new tab's id. The tab is the one you look at now, so "Fill the page
 * I'm on" fills it.
 */
export async function openTab(url: string, port?: number): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error("Only web pages open in the apply browser.");
  const at = await startBrowser({ port });
  // Chromium takes the address as the whole query, and only by PUT.
  const res = await fetch(`${base(at)}/json/new?${encodeURIComponent(url)}`, { method: "PUT", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`The apply browser didn't open the tab (${res.status}).`);
  const tab = (await res.json()) as { id: string };
  await showTab(tab.id, at);
  return tab.id;
}

/** Brings a tab to the front, by its id, without connecting: one request to the port. */
export async function showTab(targetId: string, port = applyPort()): Promise<boolean> {
  if (!port) return false;
  try {
    const res = await fetch(`${base(port)}/json/activate/${encodeURIComponent(targetId)}`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}
