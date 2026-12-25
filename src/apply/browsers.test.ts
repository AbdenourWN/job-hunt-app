import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findBrowsers, fromDesktopFile, fromWindowsProgId, NoBrowserError, profileFor, resolveBrowser, type FoundBrowser } from "./browsers";

const saved = { browser: process.env.JOB_HUNT_BROWSER, profile: process.env.JOB_HUNT_APPLY_PROFILE };
beforeEach(() => {
  delete process.env.JOB_HUNT_BROWSER;
  delete process.env.JOB_HUNT_APPLY_PROFILE;
});
afterEach(() => {
  if (saved.browser === undefined) delete process.env.JOB_HUNT_BROWSER;
  else process.env.JOB_HUNT_BROWSER = saved.browser;
  if (saved.profile === undefined) delete process.env.JOB_HUNT_APPLY_PROFILE;
  else process.env.JOB_HUNT_APPLY_PROFILE = saved.profile;
});

const brave: FoundBrowser = { id: "brave", name: "Brave", exe: "C:\\B\\brave.exe" };
const chrome: FoundBrowser = { id: "chrome", name: "Google Chrome", exe: "C:\\G\\chrome.exe" };
const edge: FoundBrowser = { id: "edge", name: "Microsoft Edge", exe: "C:\\M\\msedge.exe" };

describe("finding browsers", () => {
  it("finds them where their installers put them on Windows, in the app's order", () => {
    const there = new Set(["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"]);
    const found = findBrowsers("win32", (p) => [...there].some((t) => p.endsWith(t)));
    expect(found.map((b) => b.id)).toEqual(["chrome", "edge"]);
  });

  it("finds them in Applications on a Mac", () => {
    const found = findBrowsers("darwin", (p) => p === "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser".replace(/\//g, path.sep) || p === "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser");
    expect(found.map((b) => b.id)).toEqual(["brave"]);
  });

  it("reads Windows' default browser", () => {
    expect(fromWindowsProgId("BraveHTML")).toEqual({ kind: "chromium", id: "brave" });
    expect(fromWindowsProgId("ChromeHTML")).toEqual({ kind: "chromium", id: "chrome" });
    expect(fromWindowsProgId("MSEdgeHTM")).toEqual({ kind: "chromium", id: "edge" });
    expect(fromWindowsProgId("FirefoxURL-308046B0AF4A39CB")).toEqual({ kind: "other", name: "Firefox" });
    expect(fromWindowsProgId("")).toEqual({ kind: "unknown" });
  });

  it("reads Linux's default browser", () => {
    expect(fromDesktopFile("brave-browser.desktop\n")).toEqual({ kind: "chromium", id: "brave" });
    expect(fromDesktopFile("google-chrome.desktop")).toEqual({ kind: "chromium", id: "chrome" });
    expect(fromDesktopFile("chromium_chromium.desktop")).toEqual({ kind: "chromium", id: "chromium" });
    expect(fromDesktopFile("firefox.desktop")).toEqual({ kind: "other", name: "Firefox" });
  });
});

describe("choosing the apply browser", () => {
  const auto = { choice: "auto", path: null } as const;

  it("uses your default browser when it's a Chromium one that's installed", () => {
    expect(resolveBrowser(auto, [chrome, brave], { kind: "chromium", id: "brave" })).toMatchObject({ id: "brave", exe: brave.exe });
  });

  it("falls back on the first one found when your default can't fill forms or isn't known", () => {
    expect(resolveBrowser(auto, [chrome, edge], { kind: "other", name: "Firefox" })).toMatchObject({ id: "chrome" });
    expect(resolveBrowser(auto, [edge], { kind: "chromium", id: "brave" })).toMatchObject({ id: "edge" });
    expect(resolveBrowser(auto, [edge], { kind: "unknown" })).toMatchObject({ id: "edge" });
  });

  it("uses a browser you picked, or says it isn't installed", () => {
    expect(resolveBrowser({ choice: "edge", path: null }, [brave, edge], { kind: "chromium", id: "brave" })).toMatchObject({ id: "edge" });
    expect(() => resolveBrowser({ choice: "chrome", path: null }, [brave], { kind: "unknown" })).toThrow(/Google Chrome isn't installed/);
  });

  it("uses a program you pointed to, while it's there", () => {
    const exe = path.resolve("Portable", "chrome.exe"); // written the way this computer writes paths
    expect(resolveBrowser({ choice: "custom", path: exe }, [], { kind: "unknown" }, () => true)).toMatchObject({ id: "custom", name: "chrome", exe });
    expect(() => resolveBrowser({ choice: "custom", path: "D:\\gone.exe" }, [], { kind: "unknown" }, () => false)).toThrow(NoBrowserError);
  });

  it("says when no browser can fill forms", () => {
    expect(() => resolveBrowser(auto, [], { kind: "other", name: "Firefox" })).toThrow(/Firefox and Safari can't be used/);
  });

  it("lets JOB_HUNT_BROWSER win over everything", () => {
    process.env.JOB_HUNT_BROWSER = "C:\\Tools\\chromium.exe";
    expect(resolveBrowser({ choice: "edge", path: null }, [edge], { kind: "chromium", id: "edge" })).toMatchObject({ id: "custom", exe: "C:\\Tools\\chromium.exe" });
  });

  it("gives each browser its own profile folder, Brave keeping the one it always had", () => {
    expect(profileFor("brave", "/d")).toBe(path.join("/d", "apply-browser"));
    expect(profileFor("chrome", "/d")).toBe(path.join("/d", "apply-browser-chrome"));
    process.env.JOB_HUNT_APPLY_PROFILE = "/elsewhere";
    expect(profileFor("chrome", "/d")).toBe("/elsewhere");
  });
});
