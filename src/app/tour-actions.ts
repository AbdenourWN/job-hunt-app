"use server";
/**
 * The guided tour: keeping its place, ending it, starting it again from Settings, and the automatic work it lets you
 * choose. Picking the browser and setting up email use the same actions as Settings.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { getSetting, setSetting } from "@/db/settings";
import { saveSetup } from "@/setup/state";
import { TOUR_END } from "@/setup/tour";
import { finishTour, moveTour, startTour } from "@/setup/tour-state";

/** Keeps the stop you're on. Nothing else changes, so the page isn't drawn again. */
export async function saveTourStop(stop: number): Promise<void> {
  moveTour(getDb(), z.number().int().min(0).max(TOUR_END).parse(stop));
}

export async function endTour(): Promise<void> {
  finishTour(getDb());
  refresh();
}

/** Settings: the tour again from its first stop. This one can be closed. */
export async function replayTour(): Promise<void> {
  startTour(getDb(), true);
  refresh();
}

const AutoChoice = z.object({ collect: z.boolean(), freshness: z.boolean(), fit: z.boolean(), draft: z.boolean(), collectEveryHours: z.number().int().min(1).max(168) });

/** "What may the app do by itself?": the four switches and how often, saved together, and that part counted as chosen. */
export async function saveAutoChoice(input: z.input<typeof AutoChoice>): Promise<void> {
  const v = AutoChoice.parse(input);
  const db = getDb();
  setSetting(db, "autoTasks", { ...getSetting(db, "autoTasks"), collect: v.collect, freshness: v.freshness, fit: v.fit, draft: v.draft });
  setSetting(db, "collectEveryHours", v.collectEveryHours);
  saveSetup(db, (state) => ({ ...state, confirmed: { ...state.confirmed, auto: new Date().toISOString() } }));
  refresh();
}
