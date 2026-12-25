"use server";
/** Settings, Browser: which browser is the apply browser. */
import { existsSync, statSync } from "node:fs";
import { refresh } from "next/cache";
import { z } from "zod";
import { BROWSER_IDS } from "@/apply/browsers";
import { getDb } from "@/db/client";
import { setSetting } from "@/db/settings";

const Choice = z.object({ choice: z.enum(["auto", "custom", ...BROWSER_IDS]), path: z.string().trim().max(500).nullable() });

/** Saves the choice. A program you point to must be a file that's there. Returns what's wrong, or null. */
export async function saveApplyBrowser(input: z.input<typeof Choice>): Promise<string | null> {
  const v = Choice.parse(input);
  if (v.choice === "custom") {
    if (!v.path) return "Give the path to the browser's program.";
    if (!existsSync(v.path) || !statSync(v.path).isFile()) return "There's no program at that path.";
  }
  setSetting(getDb(), "applyBrowser", { choice: v.choice, path: v.choice === "custom" ? v.path : null });
  refresh();
  return null;
}
