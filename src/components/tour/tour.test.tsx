import { Dialog } from "@base-ui/react/dialog";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MENU_SPOTS } from "@/components/app-sidebar";
import { TOUR_STOPS, type TourFacts } from "@/setup/tour";
import { AutoPart, BrowserPart } from "./part-dialogs";
import { onScreen, overlap, padded, place, scrollFor } from "./place";
import { TourScene } from "./scenes";
import { STOPS } from "./stops";

// The dialogs only call these when a button is pressed.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/browser-actions", () => ({}));
vi.mock("@/app/mail-actions", () => ({}));
vi.mock("@/app/tour-actions", () => ({}));

const FACTS: TourFacts = {
  browser: { ok: false, name: null, found: [], pick: null },
  email: { sending: null, reading: null, client: false, clientFile: "google-oauth.json", name: "Dana Tester" },
  auto: { chosen: false, choice: { collect: true, freshness: true, fit: false, draft: false, collectEveryHours: 6 }, others: false, draftsPerDay: 5, draftCost: "about $0.05", closed: {} },
  pdf: true,
};
const NOTHING = { onLater: () => {}, onDone: () => {} };
const inDialog = (part: React.ReactNode) => renderToStaticMarkup(<Dialog.Root open>{part}</Dialog.Root>);

describe("the tour's set-up dialogs", () => {
  it("with no browser installed, say what to install and can only be left for later", () => {
    const html = inDialog(<BrowserPart facts={FACTS} {...NOTHING} />);
    expect(html).toContain("Install Brave, Chrome or Edge");
    expect(html).toContain("Look again");
    expect(html).toContain("Finish later");
    expect(html).not.toContain("Save and go on");
  });

  it("start on the browser the app would use", () => {
    const found = [{ id: "brave" as const, name: "Brave", byDefault: false }, { id: "edge" as const, name: "Microsoft Edge", byDefault: true }];
    const html = inDialog(<BrowserPart facts={{ ...FACTS, browser: { ok: false, name: null, found, pick: "edge" } }} {...NOTHING} />);
    expect(html.match(/<input[^>]*checked=""[^>]*>/g)).toEqual([expect.stringContaining('value="edge"')]);
    expect(html).toContain("your default browser");
  });

  it("keep automatic work that is still closed switched off, and say what it needs", () => {
    const auto = { ...FACTS.auto, choice: { ...FACTS.auto.choice, fit: true }, closed: { fit: "your resume" } };
    const html = inDialog(<AutoPart facts={{ ...FACTS, auto }} {...NOTHING} />);
    expect(html).toContain("Closed for now, needs your resume.");
    expect(html.match(/<[^>]*role="switch"[^>]*>/g)?.map((s) => /aria-checked="true"/.test(s))).toEqual([true, true, false, false]);
  });
});

describe("the tour's stops", () => {
  it("are the nine the tour counts", () => {
    expect(STOPS).toHaveLength(TOUR_STOPS);
  });

  it.each(STOPS.map((stop, i) => [i + 1, stop] as const))("stop %i has each part it lights up, on its page or in the menu", (n, stop) => {
    const html = renderToStaticMarkup(<TourScene stop={n - 1} />);
    for (const spot of stop.spots) {
      if (spot.startsWith("nav-")) expect(MENU_SPOTS).toContain(spot);
      else expect(html).toContain(`data-tour="${spot}"`);
    }
  });

  it("mark every invented job, draft, company and run as an example", () => {
    // Settings has nothing invented, and the Add page only a link box.
    for (const n of [0, 1, 2, 3, 4, 5, 7]) expect(renderToStaticMarkup(<TourScene stop={n} />), `stop ${n + 1}`).toContain("Example");
  });
});

describe("the tour's pop-up", () => {
  const screen = { width: 1280, height: 800 };
  const popup = { width: 384, height: 220 };

  it("goes below the lit part, centred on it, and points at its middle", () => {
    expect(place({ top: 100, left: 400, width: 200, height: 40 }, popup, screen)).toEqual({ top: 154, left: 308, side: "below", pointer: 192 });
  });

  it("goes above it when there's no room below, and beside a part as tall as the screen", () => {
    expect(place({ top: 600, left: 400, width: 200, height: 150 }, popup, screen)).toEqual({ top: 366, left: 308, side: "above", pointer: 192 });
    expect(place({ top: 20, left: 300, width: 400, height: 760 }, popup, screen)).toEqual({ top: 290, left: 714, side: "right", pointer: 110 });
  });

  it("stays on the screen, still pointing at the part, clear of its round corners", () => {
    expect(place({ top: 100, left: 0, width: 60, height: 30 }, popup, screen)).toEqual({ top: 144, left: 12, side: "below", pointer: 24 });
  });

  it("covers some of the part when the window is too small for both, and points at nothing", () => {
    expect(place({ top: 40, left: 10, width: 370, height: 420 }, { width: 366, height: 260 }, { width: 390, height: 500 })).toMatchObject({ top: 228, left: 12, side: null });
  });

  it("gets the page scrolled only when no side has room, until both show or the part is at the top", () => {
    expect(scrollFor({ top: 100, left: 400, width: 200, height: 40 }, popup, screen)).toBe(0);
    // Below needs 330 + 14 + 220 + 12 of 700, with the part starting at 240: 116 too few.
    const low = { width: 1280, height: 700 };
    const part = { top: 240, left: 280, width: 988, height: 330 };
    expect(scrollFor(part, popup, low)).toBe(116);
    expect(place({ ...part, top: part.top - 116 }, popup, low)).toMatchObject({ side: "below", top: 468 });
    expect(scrollFor({ ...part, height: 600 }, popup, low)).toBe(228);
    // Above has room, but the part hangs off the bottom of the screen.
    expect(scrollFor({ top: 500, left: 280, width: 988, height: 210 }, popup, low)).toBe(256);
  });
});

describe("a lit part's box", () => {
  const screen = { width: 1280, height: 800 };

  it("has room around it, within the screen", () => {
    expect(onScreen(padded({ top: 0, left: 0, width: 100, height: 50 }, 6), screen)).toEqual({ top: 2, left: 2, width: 104, height: 54 });
    expect(onScreen({ top: 900, left: 0, width: 100, height: 50 }, screen)).toBeNull();
  });

  it("knows when the pop-up is over it", () => {
    const box = { top: 100, left: 100, width: 100, height: 100 };
    expect(overlap(box, { top: 150, left: 150, width: 10, height: 10 })).toBe(true);
    expect(overlap(box, { top: 200, left: 100, width: 100, height: 10 })).toBe(false);
  });
});
