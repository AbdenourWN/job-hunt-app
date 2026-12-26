"use server";
/**
 * The search helper: an AI suggestion of titles and levels from your files, and saving what you want as the
 * searches a collect runs. The freehire searches are always built here from your titles, never taken as sent.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { MustWait } from "@/lib/must-wait";
import { loadCv, loadProfile, ProfileError } from "@/profile/load";
import { JobPrefs, keywordsProblem, PrefsDraft } from "@/search/plan";
import { applyPlan } from "@/search/save";
import { suggestSearch, type Suggestion } from "@/search/suggest";

/** Asks the AI for titles, levels and categories from your profile and CV. Needs both files. */
export async function suggestSearchPlan(draft: z.input<typeof PrefsDraft>): Promise<{ answer: Suggestion } | { error: string }> {
  try {
    const profile = loadProfile();
    const cv = JSON.stringify(loadCv());
    const answer = await suggestSearch(getDb(), { profile, cv }, PrefsDraft.parse(draft));
    return { answer };
  } catch (err) {
    if (err instanceof ProfileError) return { error: "Your profile and CV come first: add your resume." };
    if (err instanceof MustWait) return { error: `${err.message}: try later.` };
    const message = err instanceof Error ? err.message : String(err);
    // A small model sometimes answers in the wrong shape. What exactly was wrong with it helps nobody here.
    return { error: message.includes("did not have the expected shape") ? "The AI's answer couldn't be used. Try again, or write them yourself." : message };
  }
}

/**
 * Saves what you want and the searches it makes: your LinkedIn keywords, and freehire's searches built from your
 * titles, levels and categories (with remote ones when your places count remote jobs). Returns what's wrong, or null.
 */
export async function saveSearchPlan(input: { prefs: unknown; keywords: string }): Promise<string | null> {
  const parsed = JobPrefs.safeParse(input.prefs);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Check what you wrote.";
  const keywords = input.keywords.trim().replace(/\s+/g, " ");
  const problem = keywordsProblem(keywords);
  if (problem) return problem;
  applyPlan(getDb(), parsed.data, keywords);
  refresh();
  return null;
}
