"use client";

/** The dimmed page with the parts a stop explains lit up, and where its pop-up goes beside them. */
import { useLayoutEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { inTheMiddle, onScreen, overlap, padded, place, scrollFor, type Box, type Placed } from "./place";

export interface Spot {
  holes: Box[];
  /** The pop-up's place, once it's known. */
  at: Placed | null;
}

const NO_SPOT: Spot = { holes: [], at: null };

const partNamed = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
const screenSize = () => ({ width: window.innerWidth, height: window.innerHeight });
const sizeOf = (el: HTMLElement) => ({ width: el.offsetWidth, height: el.offsetHeight });
/** The menu's items are close together, so their rings stay tight. */
const roomAround = (name: string) => (name.startsWith("nav-") ? 2 : 6);

/** Scrolls so the first part and the pop-up both show. A page too short to scroll that far is made taller. */
function bringIntoView(names: string[], popup: HTMLElement) {
  document.body.style.minHeight = "";
  // The menu scrolls by itself in a low window.
  for (const name of names.slice(1)) partNamed(name)?.scrollIntoView({ block: "nearest" });
  window.scrollTo({ top: 0 });
  const main = partNamed(names[0]);
  if (!main) return;
  const screen = screenSize();
  const by = scrollFor(padded(main.getBoundingClientRect(), roomAround(names[0])), sizeOf(popup), screen);
  if (by === 0) return;
  const top = window.scrollY + by;
  document.body.style.minHeight = `${screen.height + top}px`;
  window.scrollTo({ top });
}

function measured(names: string[], popup: HTMLElement): Spot {
  const screen = screenSize();
  const size = sizeOf(popup);
  const boxes = names.map((name) => {
    const box = partNamed(name)?.getBoundingClientRect();
    // A part that isn't shown, like the menu on a phone, has no size.
    return box && box.width > 0 && box.height > 0 ? onScreen(padded(box, roomAround(name)), screen) : null;
  });
  const at = boxes[0] ? place(boxes[0], size, screen) : inTheMiddle(size, screen);
  // The other parts stay dark when the pop-up covers them, or when they scrolled off the top.
  const lit = (b: Box, i: number) => i === 0 || (b.height > 20 && !overlap(b, { ...at, ...size }));
  return { holes: boxes.filter((b, i) => b !== null && lit(b, i)) as Box[], at };
}

/**
 * Lights up a stop's parts: brings them into view, then gives the holes in the dimming and the pop-up's place, again
 * whenever the window, the page or the pop-up changes size, and while you scroll. Paused while a dialog is open instead.
 */
export function useSpot(spots: string[] | null, popup: HTMLElement | null, paused: boolean): Spot {
  const [spot, setSpot] = useState<Spot>(NO_SPOT);
  const key = spots?.join(" ") ?? "";

  useLayoutEffect(() => {
    if (!key || !popup) return;
    bringIntoView(key.split(" "), popup);
    return () => {
      document.body.style.minHeight = "";
      window.scrollTo({ top: 0 });
    };
  }, [key, popup]);

  useLayoutEffect(() => {
    if (!key || !popup || paused) return;
    const names = key.split(" ");
    const measure = () => {
      const next = measured(names, popup);
      setSpot((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resized = () => {
      bringIntoView(names, popup);
      later();
    };
    const observer = new ResizeObserver(later);
    for (const el of [document.body, popup, ...names.map(partNamed)]) if (el) observer.observe(el);
    window.addEventListener("resize", resized);
    window.addEventListener("scroll", later, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resized);
      window.removeEventListener("scroll", later, true);
    };
  }, [key, popup, paused]);

  return key && !paused ? spot : NO_SPOT;
}

/** The page dimmed, with a lit hole and a ring around each part the stop explains. It takes every click. */
export function Spotlight({ holes, stop }: { holes: Box[]; stop: number }) {
  return (
    <div aria-hidden="true" className="fixed inset-0 z-50">
      <svg className="absolute inset-0 size-full">
        <defs>
          <mask id="tour-spotlight">
            <rect width="100%" height="100%" fill="white" />
            {holes.map((h, i) => (
              <rect key={i} x={h.left} y={h.top} width={h.width} height={h.height} rx="14" fill="black" />
            ))}
          </mask>
        </defs>
        <rect width="100%" height="100%" mask="url(#tour-spotlight)" className="fill-[rgb(4_7_13/0.78)]" />
      </svg>
      {holes.map((h, i) => (
        <div
          key={`${stop}-${i}`}
          data-tour-ring=""
          className="absolute animate-in rounded-[14px] ring-2 ring-primary shadow-[0_0_26px_-2px_var(--primary)] duration-300 fade-in-0"
          style={{ top: h.top, left: h.left, width: h.width, height: h.height }}
        />
      ))}
    </div>
  );
}

const POINTER = {
  below: "-top-2 border-t border-l",
  above: "-bottom-2 border-r border-b",
  right: "-left-2 border-b border-l",
  left: "-right-2 border-t border-r",
};

/** The small corner on the pop-up's edge that points at the lit part. */
export function Pointer({ at }: { at: Placed | null }) {
  if (!at?.side) return null;
  const along = at.side === "below" || at.side === "above" ? { left: at.pointer - 8 } : { top: at.pointer - 8 };
  return <span aria-hidden="true" className={cn("absolute size-3.5 rotate-45 bg-popover", POINTER[at.side])} style={along} />;
}
