/** The searches before you say what you want: none. "What you want" (src/search/plan.ts) writes them, and your places come from your location lists. */
import type { Searches } from "./types";

export const DEFAULT_SEARCHES: Searches = { days: 14, freehire: [], linkedin: { keywords: "", perCollect: 8 } };
