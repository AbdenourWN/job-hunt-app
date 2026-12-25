"use server";
/** The setup wizard: the steps you open, what you confirm, and finishing, which opens the app's pages. */
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { canFinish, checkSetup } from "@/setup/checks";
import { saveSetup, SETUP_STEPS, type SetupStep } from "@/setup/state";

/** Marks a step as opened. */
export async function seeStep(step: SetupStep): Promise<void> {
  const s = z.enum(SETUP_STEPS).parse(step);
  saveSetup(getDb(), (state) => (state.seen.includes(s) ? state : { ...state, seen: [...state.seen, s] }));
  refresh();
}

/** Confirms what to search for, where, or the automatic tasks: the defaults count only once you have. */
export async function confirmStep(kind: "search" | "places" | "auto"): Promise<void> {
  const k = z.enum(["search", "places", "auto"]).parse(kind);
  saveSetup(getDb(), (state) => ({ ...state, confirmed: { ...state.confirmed, [k]: new Date().toISOString() } }));
  refresh();
}

/** Finishes setup when every required step works. Returns the steps still missing (none when it finished). */
export async function finishSetup(): Promise<SetupStep[]> {
  const db = getDb();
  const missing = canFinish(await checkSetup(db));
  if (!missing.length) saveSetup(db, (state) => ({ ...state, finishedAt: state.finishedAt ?? new Date().toISOString() }));
  refresh();
  return missing;
}
