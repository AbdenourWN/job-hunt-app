"use client";

/**
 * The guided tour: an example page for each stop, the part it explains lit up, and a pop-up with Back and Next.
 * While it runs the app is locked: the rest of the page dims and takes no clicks, and focus stays in the pop-up. The
 * first tour can't be skipped; a replay from Settings can be closed. A stop with a part left to set up offers
 * "Set it up now" or "Finish later". The end says where your setup stands, over the real page again.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Clock, ExternalLink, Loader2, PartyPopper, Search, Wrench, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { collectNow, openApplyBrowser } from "@/app/actions";
import { endTour, saveTourStop } from "@/app/tour-actions";
import { runsChanged } from "@/components/live-runs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { autoSummary, emailSummary, endRows, TOUR_END, TOUR_STOPS, type TourFacts, type TourState } from "@/setup/tour";
import { AutoPart, BrowserPart, EmailPart, TOUR_BUTTON } from "./part-dialogs";
import { TourScene } from "./scenes";
import { Pointer, Spotlight, useSpot } from "./spotlight";
import { STOPS, type TourPart } from "./stops";
import { setTourPage } from "./tour-page";

/** The nine dashes at the top of the pop-up, filled up to this stop with one gradient. */
function Progress({ n }: { n: number }) {
  return (
    <div className="flex gap-1.5" aria-hidden="true">
      {Array.from({ length: TOUR_STOPS }, (_, i) => (
        <span
          key={i}
          className={cn("h-1 flex-1 rounded-full", i < n ? "bg-brand" : "bg-muted")}
          style={i < n ? { backgroundSize: `${TOUR_STOPS * 100}% 100%`, backgroundPosition: `${(i / (TOUR_STOPS - 1)) * 100}% 0` } : undefined}
        />
      ))}
    </div>
  );
}

interface PartNote {
  done: boolean;
  text: string;
}

/** What a stop's part needs, or how it's set up. */
function partNote(part: TourPart, f: TourFacts): PartNote {
  if (part === "browser") {
    if (f.browser.ok) return { done: true, text: `Forms open in ${f.browser.name}. Sign in to the job sites you use there, once.` };
    return { done: false, text: f.browser.found.length ? "This needs a browser the app can use. It takes one choice." : "This needs Brave, Chrome, Edge or another Chromium browser. None is installed yet." };
  }
  if (part === "email") {
    const set = emailSummary(f.email);
    return set ? { done: true, text: set } : { done: false, text: "This needs your email. It takes a few steps." };
  }
  if (f.auto.chosen) return { done: true, text: `${autoSummary(f.auto)} You can change it in Settings.` };
  return { done: false, text: "The app can also do some work by itself. Everything is off until you choose." };
}

/** Opens the browser forms are filled in, to sign in to job sites there. */
function OpenWindow() {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Button variant="outline" size="sm" className="mt-2 h-9 rounded-lg px-3" disabled={pending} onClick={() => start(async () => setProblem(await openApplyBrowser()))}>
        <ExternalLink aria-hidden="true" />
        Open that window
      </Button>
      <span role="status" className="mt-1 block text-xs text-(--tone-red-fg) empty:hidden">
        {problem}
      </span>
    </>
  );
}

interface TipProps {
  n: number;
  facts: TourFacts;
  replay: boolean;
  primary: RefObject<HTMLButtonElement | null>;
  onBack: () => void;
  onNext: () => void;
  onSetUp: () => void;
  onClose: () => void;
}

/** A stop's pop-up: where it is, what the lit part does, and the way on. */
function Tip({ n, facts, replay, primary, onBack, onNext, onSetUp, onClose }: TipProps) {
  const stop = STOPS[n];
  const note = stop.part ? partNote(stop.part, facts) : null;
  const toSetUp = !!note && !note.done;
  const last = n === TOUR_STOPS - 1;
  return (
    <div key={n} className="animate-in duration-200 fade-in-0 slide-in-from-bottom-1">
      {replay && (
        <Button variant="ghost" size="icon" aria-label="Close the tour" onClick={onClose} className="absolute top-3 right-3 size-9">
          <X aria-hidden="true" />
        </Button>
      )}
      <div className={cn(replay && "mr-11")}>
        <Progress n={n + 1} />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {n + 1} of {TOUR_STOPS}
      </p>
      <DialogPrimitive.Title className="mt-0.5 font-heading text-xl leading-snug font-bold">{stop.title}</DialogPrimitive.Title>
      <DialogPrimitive.Description render={<div />} className="mt-1.5 grid gap-3 text-[15px] leading-relaxed text-foreground/85">
        {stop.text.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </DialogPrimitive.Description>
      {note && (
        <div className={cn("mt-3.5 flex gap-2.5 rounded-xl border p-3 text-sm", note.done ? "border-(--tone-green-fg)/30 bg-(--tone-green-bg)" : "border-(--tone-orange-fg)/30 bg-(--tone-orange-bg)")}>
          {note.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-(--tone-green-fg)" aria-hidden="true" /> : <Wrench className="mt-0.5 size-4 shrink-0 text-(--tone-orange-fg)" aria-hidden="true" />}
          <div className="min-w-0 text-foreground">
            {note.text}
            {note.done && stop.part === "browser" && <OpenWindow />}
          </div>
        </div>
      )}
      <div className="mt-4 flex items-center gap-2.5">
        {toSetUp ? (
          <>
            <Button variant="outline" aria-label="Back" className="size-11 rounded-[10px]" onClick={onBack}>
              <ArrowLeft aria-hidden="true" />
            </Button>
            <span className="flex-1" />
            <Button variant="outline" className={TOUR_BUTTON} onClick={onNext}>
              Finish later
            </Button>
            <Button ref={primary} className={TOUR_BUTTON} onClick={onSetUp}>
              {stop.part === "auto" ? "Choose now" : "Set it up now"}
            </Button>
          </>
        ) : (
          <>
            {n > 0 && (
              <Button variant="outline" className={TOUR_BUTTON} onClick={onBack}>
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
            )}
            <span className="flex-1" />
            <Button ref={primary} className={TOUR_BUTTON} onClick={onNext}>
              {last ? "Finish the tour" : "Next"}
              {last ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** "That's the whole app": where each part you could leave for later stands, and the first collect. */
function End({ facts, replay, primary }: { facts: TourFacts; replay: boolean; primary: RefObject<HTMLButtonElement | null> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const finish = () =>
    start(async () => {
      if (!replay) {
        await collectNow();
        runsChanged();
      }
      await endTour();
      if (!replay) router.push("/");
    });
  const setUp = (step: string) =>
    start(async () => {
      await endTour();
      router.push(`/setup?step=${step}`);
    });
  return (
    <>
      <div className="px-6 pt-7 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-[0_0_34px_-4px_var(--brand-2)]">
          <PartyPopper className="size-7" aria-hidden="true" />
        </span>
        <DialogPrimitive.Title className="mt-3.5 font-heading text-[27px] leading-tight font-bold">That&apos;s the whole app</DialogPrimitive.Title>
        <DialogPrimitive.Description className="mt-1 text-[15px] text-muted-foreground">The examples are gone now. Here is where your setup stands.</DialogPrimitive.Description>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-5">
        {endRows(facts).map((r) => (
          <li key={r.step} className="flex items-center gap-3.5 border-t py-3">
            {r.done ? <CircleCheck className="size-5.5 shrink-0 text-(--tone-green-fg)" aria-hidden="true" /> : <Clock className="size-5.5 shrink-0 text-(--tone-orange-fg)" aria-hidden="true" />}
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">
                {r.title}
                <span className="sr-only">{r.done ? ", set up" : ", left for later"}</span>
              </span>
              <span className="block text-sm text-muted-foreground">{r.detail}</span>
            </span>
            {!r.done && (
              <Button variant="outline" className="h-10 rounded-[10px] px-3.5 font-semibold" disabled={pending} onClick={() => setUp(r.step)}>
                Set it up
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t bg-muted/40 px-6 py-4">
        <span className="min-w-0 flex-1 text-sm text-muted-foreground">See the tour again any time in Settings</span>
        <Button ref={primary} className={TOUR_BUTTON} disabled={pending} onClick={finish}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : replay ? <Check aria-hidden="true" /> : <Search aria-hidden="true" />}
          {replay ? "Done" : "Find my first jobs"}
        </Button>
      </div>
    </>
  );
}

export function Tour({ state, facts, children }: { state: TourState; facts: TourFacts; children: ReactNode }) {
  const [stop, setStop] = useState(() => Math.min(Math.max(0, state.stop), TOUR_END));
  const [settingUp, setSettingUp] = useState(false);
  const [popup, setPopup] = useState<HTMLElement | null>(null);
  const [, startClosing] = useTransition();
  const primary = useRef<HTMLButtonElement>(null);
  const end = stop >= TOUR_END;
  const current = end ? null : STOPS[stop];
  const centered = end || settingUp;
  const spot = useSpot(current?.spots ?? null, popup, settingUp);

  // The menu shows the stop's page as the open one, and the real page again once the tour is over.
  useEffect(() => setTourPage(current?.page ?? null), [current]);
  useEffect(() => () => setTourPage(null), []);
  // The app behind takes no keys either: without this, a click on the dimmed page and Shift+Tab reach the menu. The
  // pop-up is outside this frame.
  useEffect(() => {
    const app = document.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]');
    if (!app) return;
    app.inert = true;
    return () => {
      app.inert = false;
    };
  }, []);
  // Each stop starts with its main button in focus, so Enter goes on.
  useEffect(() => {
    if (!settingUp) primary.current?.focus();
  }, [stop, settingUp]);

  const go = (next: number) => {
    setSettingUp(false);
    setStop(next);
    void saveTourStop(next);
  };
  const close = () => startClosing(() => endTour());

  return (
    <>
      {end ? (
        children
      ) : (
        // Nothing here moves when it appears: the rings are drawn around where its parts are.
        <div inert data-tour-scene="" className="contents **:animate-none!">
          <TourScene stop={stop} />
        </div>
      )}
      <DialogPrimitive.Root
        open
        modal="trap-focus"
        disablePointerDismissal
        onOpenChange={(open, details) => {
          if (open || details.reason !== "escape-key") return;
          // Escape closes a "Set it up now" dialog, back to its stop; and a replay. The first tour stays.
          if (settingUp) setSettingUp(false);
          else if (state.replay) close();
        }}
      >
        <DialogPrimitive.Portal>
          <Spotlight holes={spot.holes} stop={stop} />
          <DialogPrimitive.Popup
            ref={setPopup}
            initialFocus={primary}
            finalFocus={false}
            style={spot.at ? { top: spot.at.top, left: spot.at.left } : undefined}
            className={cn(
              "fixed z-50 border bg-popover text-popover-foreground shadow-[0_24px_60px_-12px_rgb(0_0_0/0.55),0_0_40px_-14px_var(--primary)] outline-none",
              centered ? "top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl" : "w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl p-5",
              // Until its place is known. Not hidden: a hidden button can't take the focus.
              !centered && !spot.at && "opacity-0",
            )}
          >
            <Pointer at={spot.at} />
            {end ? (
              <End facts={facts} replay={state.replay} primary={primary} />
            ) : settingUp && current?.part === "browser" ? (
              <BrowserPart facts={facts} onLater={() => go(stop + 1)} onDone={() => go(stop + 1)} />
            ) : settingUp && current?.part === "email" ? (
              <EmailPart facts={facts} onLater={() => go(stop + 1)} onDone={() => go(stop + 1)} />
            ) : settingUp && current?.part === "auto" ? (
              <AutoPart facts={facts} onLater={() => go(stop + 1)} onDone={() => go(stop + 1)} />
            ) : (
              <Tip n={stop} facts={facts} replay={state.replay} primary={primary} onBack={() => go(stop - 1)} onNext={() => go(stop + 1)} onSetUp={() => setSettingUp(true)} onClose={close} />
            )}
            <p className="sr-only" aria-live="polite">
              {current && !settingUp ? `${stop + 1} of ${TOUR_STOPS}: ${current.title}` : ""}
            </p>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
