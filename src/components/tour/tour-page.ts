"use client";

/** The page the tour's stop is on, so the menu shows it as the open one. Null when no tour runs. */
import { useSyncExternalStore } from "react";

let page: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function setTourPage(next: string | null) {
  if (next === page) return;
  page = next;
  for (const listener of listeners) listener();
}

export function useTourPage(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => page,
    () => null,
  );
}
