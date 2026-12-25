/**
 * The keyboard shortcuts of the job and draft pages, in one place so no two buttons share a key. All on the left
 * hand. Keys that spend Claude usage or change a job need Shift. Plain data, so server pages can pass one to a
 * client button.
 */

/** A key, lowercase ("p"), and whether it needs Shift. */
export interface Shortcut {
  key: string;
  shift?: boolean;
}

export const SHORTCUTS = {
  posting: { key: "e" },
  openWithoutFilling: { key: "r" },
  jobPage: { key: "a" },
  /** Opens the drop dialog, which asks before dropping: no Shift needed. */
  drop: { key: "x" },
  draft: { key: "d", shift: true },
  fill: { key: "f", shift: true },
  sent: { key: "s", shift: true },
} satisfies Record<string, Shortcut>;

/** "E", or "Shift+D": for a title. */
export const shortcutLabel = (s: Shortcut) => `${s.shift ? "Shift+" : ""}${s.key.toUpperCase()}`;
