/** Where the tour's pop-up goes, beside the part it lights up. Screen coordinates, in pixels. */

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Placed {
  top: number;
  left: number;
  /** The side of the lit part it's on. Null when it covers some of the part, or there is none on the screen. */
  side: "below" | "above" | "right" | "left" | null;
  /** How far along its edge the pointer to the lit part goes. */
  pointer: number;
}

/** Between the lit part and the pop-up. */
const GAP = 14;
/** Kept free at the screen's edges. */
const EDGE = 12;
const SIDES = ["below", "above", "right", "left"] as const;
/** The least room a side needs: scrolling rounds to whole pixels, so one too few still fits. */
const FITS = -1;

const between = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** A part's box with some room around it. */
export function padded(box: Box, pad: number): Box {
  return { top: box.top - pad, left: box.left - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
}

/** The piece of a box that's on the screen, or null when none of it is. */
export function onScreen(box: Box, screen: Size): Box | null {
  const top = Math.max(2, box.top);
  const left = Math.max(2, box.left);
  const width = Math.min(screen.width - 2, box.left + box.width) - left;
  const height = Math.min(screen.height - 2, box.top + box.height) - top;
  return width > 0 && height > 0 ? { top, left, width, height } : null;
}

export function overlap(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

/** The room left on each side of the part once the pop-up is there: below zero where it doesn't fit. */
function spare(part: Box, popup: Size, screen: Size) {
  return {
    below: screen.height - part.top - part.height - popup.height - GAP - EDGE,
    above: part.top - popup.height - GAP - EDGE,
    right: screen.width - part.left - part.width - popup.width - GAP - EDGE,
    left: part.left - popup.width - GAP - EDGE,
  };
}

/**
 * How far to scroll down so the lit part and the pop-up below it both show. Not at all when the whole part shows already
 * and some side has room for the pop-up, and never so far that the top of the part leaves the screen.
 */
export function scrollFor(part: Box, popup: Size, screen: Size): number {
  const room = spare(part, popup, screen);
  if (part.top + part.height <= screen.height && SIDES.some((s) => room[s] >= FITS)) return 0;
  return Math.max(0, Math.min(-room.below, part.top - EDGE));
}

/**
 * The pop-up below the lit part, else above it, to its right or its left, whichever fits first. When none does (a small
 * window), the side with the most room, and the pop-up kept on the screen even if it covers some of the part.
 */
export function place(part: Box, popup: Size, screen: Size): Placed {
  const room = spare(part, popup, screen);
  const fits = SIDES.find((s) => room[s] >= FITS);
  const side = fits ?? SIDES.reduce((best, s) => (room[s] > room[best] ? s : best));
  const middle = { x: part.left + part.width / 2, y: part.top + part.height / 2 };
  const vertical = side === "below" || side === "above";
  const top = side === "below" ? part.top + part.height + GAP : side === "above" ? part.top - GAP - popup.height : middle.y - popup.height / 2;
  const left = side === "right" ? part.left + part.width + GAP : side === "left" ? part.left - GAP - popup.width : middle.x - popup.width / 2;
  const at = { top: between(top, EDGE, screen.height - popup.height - EDGE), left: between(left, EDGE, screen.width - popup.width - EDGE) };
  // Clear of the pop-up's round corners.
  const pointer = vertical ? between(middle.x - at.left, 24, popup.width - 24) : between(middle.y - at.top, 24, popup.height - 24);
  return { ...at, side: fits ?? null, pointer };
}

/** The pop-up in the middle of the screen, for a stop with nothing to light. */
export function inTheMiddle(popup: Size, screen: Size): Placed {
  return { top: Math.max(EDGE, (screen.height - popup.height) / 2), left: Math.max(EDGE, (screen.width - popup.width) / 2), side: null, pointer: 0 };
}
