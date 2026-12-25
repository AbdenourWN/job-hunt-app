/**
 * Where you left each list: its whole address after the "?" (filters, tab, page, sort, rows), kept in this browser.
 * The address stays the truth: links into a list carry what was saved, so a plain address means a plain list and
 * Clear filters can't be undone by a restore. Only the screens call this.
 */
const KEY = "jh-lists";
const CHANGED = "lists-changed";

/** The pages with a list, and what a link back to each says. */
export const LIST_NAMES: Record<string, string> = {
  "/": "Inbox",
  "/add": "Add a job",
  "/review": "Review",
  "/applications": "Applications",
  "/companies": "Companies",
  "/dropped": "Dropped",
  "/activity": "Activity",
  "/settings": "Settings",
  "/notifications": "Notifications",
};

// One-offs in the address, not a place in a list: `run` follows one pasted link's progress.
const NOT_KEPT: Record<string, string[]> = { "/add": ["run"] };

export interface ListMemory {
  /** The list you were on last. */
  last: string | null;
  queries: Record<string, string>;
}

export const NO_MEMORY = "{}";
export const isList = (path: string) => path in LIST_NAMES;

export function parseMemory(raw: string): ListMemory {
  try {
    const memory = JSON.parse(raw);
    return { last: typeof memory.last === "string" && isList(memory.last) ? memory.last : null, queries: memory.queries && typeof memory.queries === "object" ? memory.queries : {} };
  } catch {
    return { last: null, queries: {} };
  }
}

/** What is worth keeping of a list's address. */
export function keptQuery(path: string, query: string): string {
  const params = new URLSearchParams(query);
  for (const key of NOT_KEPT[path] ?? []) params.delete(key);
  return params.toString();
}

/** The address a link into a list opens: what was saved, with whatever the link itself asks for on top. */
export function withSaved(href: string, queries: Record<string, string>): string {
  const [path, own] = href.split("?");
  const saved = queries[path];
  if (!saved) return href;
  const merged = new URLSearchParams(saved);
  for (const [key, value] of new URLSearchParams(own)) merged.set(key, value);
  return `${path}?${merged}`;
}

// Browser storage can be missing or refuse: the links then simply stay plain.
export function readMemory(): string {
  try {
    return localStorage.getItem(KEY) ?? NO_MEMORY;
  } catch {
    return NO_MEMORY;
  }
}

/** Saves where a list is now. A plain address forgets it, which is what Clear filters ends in. */
export function saveList(path: string, query: string) {
  const before = readMemory();
  const memory = parseMemory(before);
  const kept = keptQuery(path, query);
  if (kept) memory.queries[path] = kept;
  else delete memory.queries[path];
  memory.last = path;
  const raw = JSON.stringify(memory);
  if (raw === before) return;
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls back when a list's place changes here or in another tab. */
export function subscribeLists(callback: () => void) {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

// How far down each list you were when a link took you out of it, used once on the way back. A reload forgets it.
const scrolls = new Map<string, number>();

export const keepScroll = (path: string, y: number) => void scrolls.set(path, y);

export function takeScroll(path: string): number | null {
  const y = scrolls.get(path) ?? null;
  scrolls.delete(path);
  return y;
}
