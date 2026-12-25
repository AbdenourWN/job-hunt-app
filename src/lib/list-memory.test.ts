import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepScroll, parseMemory, readMemory, saveList, takeScroll, withSaved } from "./list-memory";

describe("a link into a list", () => {
  const queries = { "/": "country=NL&tab=below&bestPage=3", "/settings": "tab=ai&q=visa" };

  it("opens the list where you left it", () => {
    expect(withSaved("/", queries)).toBe("/?country=NL&tab=below&bestPage=3");
  });

  it("lets what the link asks for win over what was saved", () => {
    expect(withSaved("/?tab=best", queries)).toBe("/?country=NL&tab=best&bestPage=3");
    expect(withSaved("/settings?tab=gmail", queries)).toBe("/settings?tab=gmail&q=visa");
  });

  it("stays as it is with nothing saved, or when it isn't a list", () => {
    expect(withSaved("/review", queries)).toBe("/review");
    expect(withSaved("/?tab=best", {})).toBe("/?tab=best");
    expect(withSaved("/jobs/5", queries)).toBe("/jobs/5");
  });
});

describe("remembering a list", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal("window", new EventTarget());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps each list's whole address and which list was last", () => {
    saveList("/", "country=NL&bestPage=2");
    saveList("/applications", "stage=interview");
    expect(parseMemory(readMemory())).toEqual({ last: "/applications", queries: { "/": "country=NL&bestPage=2", "/applications": "stage=interview" } });
  });

  it("forgets a list once its address is plain, as after Clear filters", () => {
    saveList("/", "country=NL");
    saveList("/", "");
    expect(parseMemory(readMemory()).queries).toEqual({});
  });

  it("never keeps a one-off from the address", () => {
    saveList("/add", "run=12&page=2");
    expect(parseMemory(readMemory()).queries).toEqual({ "/add": "page=2" });
    saveList("/add", "run=12");
    expect(parseMemory(readMemory()).queries).toEqual({});
  });

  it("tells anyone listening only when something changed", () => {
    const heard = vi.fn();
    window.addEventListener("lists-changed", heard);
    saveList("/", "min=70");
    saveList("/", "min=70");
    expect(heard).toHaveBeenCalledOnce();
  });

  it("starts empty from a broken entry or from storage that refuses", () => {
    expect(parseMemory("not json")).toEqual({ last: null, queries: {} });
    expect(parseMemory('{"last":"/nowhere"}')).toEqual({ last: null, queries: {} });
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("refused");
      },
    });
    expect(readMemory()).toBe("{}");
  });

  it("gives a scroll position back once", () => {
    keepScroll("/", 640);
    expect(takeScroll("/")).toBe(640);
    expect(takeScroll("/")).toBeNull();
  });
});
