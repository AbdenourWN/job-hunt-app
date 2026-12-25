/**
 * Which browser is the apply browser. The app drives it through Chromium's debugging port, so it must be
 * Chromium-based: Brave, Chrome, Edge, Vivaldi, Opera or Chromium. Firefox and Safari can't fill forms here
 * (Playwright's connect-over-CDP works only with Chromium browsers).
 *
 * The choice (Settings, Browser) is "auto": your default browser when it's Chromium-based, or else the first
 * one found; or a browser by name; or a program you point to. Each browser gets its own profile folder, so
 * your sign-ins in one stay put when you switch; Brave keeps data/apply-browser, the folder it always had.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const BROWSER_IDS = ["brave", "chrome", "chromium", "vivaldi", "edge", "opera"] as const;
export type BrowserId = (typeof BROWSER_IDS)[number];

export const BROWSER_NAMES: Record<BrowserId, string> = { brave: "Brave", chrome: "Google Chrome", chromium: "Chromium", vivaldi: "Vivaldi", edge: "Microsoft Edge", opera: "Opera" };

/** What your computer opens web links with: one of ours, a browser that can't fill forms, or not known. */
export type DefaultBrowser = { kind: "chromium"; id: BrowserId } | { kind: "other"; name: string } | { kind: "unknown" };

export interface FoundBrowser {
  id: BrowserId;
  name: string;
  exe: string;
}

/** The browser the app uses: its name, program and profile folder. */
export interface ApplyBrowser {
  id: BrowserId | "custom";
  name: string;
  exe: string;
  profile: string;
}

const env = (key: string, fallback: string) => process.env[key] || fallback;

/** Where each browser's installer puts its program, per system. */
function candidates(id: BrowserId, platform: NodeJS.Platform): string[] {
  if (platform === "win32") {
    const pf = env("PROGRAMFILES", "C:\\Program Files");
    const pf86 = env("PROGRAMFILES(X86)", "C:\\Program Files (x86)");
    const local = env("LOCALAPPDATA", path.win32.join(os.homedir(), "AppData", "Local"));
    const at = (...rel: string[]) => [pf, pf86, local].map((root) => path.win32.join(root, ...rel));
    return {
      brave: at("BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      chrome: at("Google", "Chrome", "Application", "chrome.exe"),
      chromium: at("Chromium", "Application", "chrome.exe"),
      vivaldi: at("Vivaldi", "Application", "vivaldi.exe"),
      edge: at("Microsoft", "Edge", "Application", "msedge.exe"),
      opera: [path.win32.join(local, "Programs", "Opera", "opera.exe"), ...at("Opera", "opera.exe")],
    }[id];
  }
  if (platform === "darwin") {
    const app = { brave: "Brave Browser", chrome: "Google Chrome", chromium: "Chromium", vivaldi: "Vivaldi", edge: "Microsoft Edge", opera: "Opera" }[id];
    return ["/Applications", path.join(os.homedir(), "Applications")].map((root) => path.join(root, `${app}.app`, "Contents", "MacOS", app));
  }
  // Linux and the rest: the commands their packages install, looked up on the PATH.
  return {
    brave: ["brave-browser", "brave", "brave-browser-stable"],
    chrome: ["google-chrome-stable", "google-chrome"],
    chromium: ["chromium", "chromium-browser"],
    vivaldi: ["vivaldi-stable", "vivaldi"],
    edge: ["microsoft-edge-stable", "microsoft-edge"],
    opera: ["opera"],
  }[id];
}

/** A command's full path on the PATH, or null. */
function onPath(cmd: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, cmd))) return path.join(dir, cmd);
  }
  return null;
}

/** The Chromium browsers installed on this computer, in the order the app falls back on them. */
export function findBrowsers(platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): FoundBrowser[] {
  const found: FoundBrowser[] = [];
  for (const id of BROWSER_IDS) {
    const list = candidates(id, platform);
    const exe = platform === "win32" || platform === "darwin" ? list.find((p) => exists(p)) : list.map(onPath).find((p): p is string => !!p);
    if (exe) found.push({ id, name: BROWSER_NAMES[id], exe });
  }
  return found;
}

/** Windows' name for the browser that opens https links ("BraveHTML", "ChromeHTML", "MSEdgeHTM"…), as ours. */
export function fromWindowsProgId(progId: string): DefaultBrowser {
  const p = progId.trim();
  if (!p) return { kind: "unknown" };
  const ours: [RegExp, BrowserId][] = [
    [/^Brave/i, "brave"],
    [/^ChromeHTML|^Chrome/i, "chrome"],
    [/^Chromium/i, "chromium"],
    [/^MSEdge/i, "edge"],
    [/^Vivaldi/i, "vivaldi"],
    [/^Opera/i, "opera"],
  ];
  const hit = ours.find(([re]) => re.test(p));
  if (hit) return { kind: "chromium", id: hit[1] };
  return { kind: "other", name: /^Firefox/i.test(p) ? "Firefox" : p };
}

/** The desktop file Linux opens web links with ("brave-browser.desktop"…), as ours. */
export function fromDesktopFile(file: string): DefaultBrowser {
  const f = file.trim().toLowerCase();
  if (!f) return { kind: "unknown" };
  const ours: [RegExp, BrowserId][] = [
    [/^brave/, "brave"],
    [/^google-chrome/, "chrome"],
    [/^chromium/, "chromium"],
    [/^microsoft-edge/, "edge"],
    [/^vivaldi/, "vivaldi"],
    [/^opera/, "opera"],
  ];
  const hit = ours.find(([re]) => re.test(f));
  if (hit) return { kind: "chromium", id: hit[1] };
  return { kind: "other", name: f.startsWith("firefox") ? "Firefox" : f.replace(/\.desktop$/, "") };
}

let cachedDefault: { at: number; value: DefaultBrowser } | null = null;

/**
 * Your default browser: Windows keeps it in the registry, Linux tells it through xdg-settings. On a Mac it isn't
 * read (unknown), and the app takes the first browser it finds. Looked up at most once a minute.
 */
export function defaultBrowser(platform: NodeJS.Platform = process.platform): DefaultBrowser {
  if (cachedDefault && Date.now() - cachedDefault.at < 60_000) return cachedDefault.value;
  let value: DefaultBrowser = { kind: "unknown" };
  try {
    if (platform === "win32") {
      const out = execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice", "/v", "ProgId"], { encoding: "utf8", timeout: 3000, windowsHide: true });
      value = fromWindowsProgId(/ProgId\s+REG_SZ\s+(\S+)/.exec(out)?.[1] ?? "");
    } else if (platform === "linux") {
      value = fromDesktopFile(execFileSync("xdg-settings", ["get", "default-web-browser"], { encoding: "utf8", timeout: 3000 }));
    }
  } catch {
    value = { kind: "unknown" };
  }
  cachedDefault = { at: Date.now(), value };
  return value;
}

/** Each browser's own profile folder for the apply browser; Brave keeps the one it always had. */
export function profileFor(id: BrowserId | "custom", dataDir = path.join(process.cwd(), "data")): string {
  if (process.env.JOB_HUNT_APPLY_PROFILE) return process.env.JOB_HUNT_APPLY_PROFILE;
  return path.join(dataDir, id === "brave" ? "apply-browser" : `apply-browser-${id}`);
}

/** What you chose in Settings, Browser. */
export interface BrowserChoice {
  choice: "auto" | BrowserId | "custom";
  path: string | null;
}

/** Why the choice can't be used, worded for you. */
export class NoBrowserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoBrowserError";
  }
}

/**
 * The browser a choice means on this computer. JOB_HUNT_BROWSER (a program's path) comes first. "auto" is your
 * default browser if it's a Chromium one that's installed, else the first one found.
 */
export function resolveBrowser(choice: BrowserChoice, found: FoundBrowser[], byDefault: DefaultBrowser, exists: (p: string) => boolean = existsSync): ApplyBrowser {
  const forced = process.env.JOB_HUNT_BROWSER;
  if (forced) return { id: "custom", name: path.basename(forced).replace(/\.exe$/i, ""), exe: forced, profile: profileFor("custom") };
  const withProfile = (b: FoundBrowser): ApplyBrowser => ({ ...b, profile: profileFor(b.id) });
  if (choice.choice === "custom") {
    if (!choice.path || !exists(choice.path)) throw new NoBrowserError("The browser program you picked isn't there any more: pick another in Settings, Browser.");
    return { id: "custom", name: path.basename(choice.path).replace(/\.exe$/i, ""), exe: choice.path, profile: profileFor("custom") };
  }
  if (choice.choice !== "auto") {
    const picked = found.find((b) => b.id === choice.choice);
    if (!picked) throw new NoBrowserError(`${BROWSER_NAMES[choice.choice]} isn't installed where the app looks: pick another in Settings, Browser.`);
    return withProfile(picked);
  }
  const preferred = byDefault.kind === "chromium" ? found.find((b) => b.id === byDefault.id) : undefined;
  const first = preferred ?? found[0];
  if (!first) throw new NoBrowserError("No browser the app can fill forms in is installed: install Brave, Chrome, Edge or Chromium (Firefox and Safari can't be used).");
  return withProfile(first);
}
