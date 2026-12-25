/**
 * Mailmeteor's free email finder, used the way it is meant to be: one person at a time, by you. The app types the
 * person's name and the company's site into its two fields and lets go of the browser; you press Find EMAIL, and
 * Cloudflare's check sees you, in a real browser. Then the app reads the answer off the page. It never presses
 * anything, never opens the finder with a search in its address (that starts a search by itself), and never
 * touches the check.
 */
import type { Page } from "playwright-core";

export const FINDER_URL = "https://mailmeteor.com/tools/email-finder";

/** What the finder shows. */
export type FinderResult =
  | { kind: "found"; name: string; email: string; status: string }
  | { kind: "none" }
  | { kind: "error"; headline: string }
  | { kind: "searching" }
  | { kind: "not searched" };

/** The finder's page isn't what the app knows: Mailmeteor changed it. */
export class FinderChanged extends Error {
  constructor() {
    super("Mailmeteor's page changed, so the app can't use it. Paste the address yourself.");
    this.name = "FinderChanged";
  }
}

const ADDRESS = /^[^\s@<>()]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/**
 * What the result box says, from its lines of text, the status chip and whether it's still loading. Found:
 * the name, then the address, with a chip ("Valid", or another word when Mailmeteor couldn't verify it).
 */
export function interpret(lines: string[], chip: string | null, loading: boolean): FinderResult {
  if (loading) return { kind: "searching" };
  const text = lines.map((l) => l.trim()).filter(Boolean);
  if (!text.length) return { kind: "not searched" };
  const email = text.find((l) => ADDRESS.test(l));
  if (chip && email) return { kind: "found", name: text[0], email: email.toLowerCase(), status: chip.trim().toLowerCase() };
  if (/^oops/i.test(text[0])) return { kind: "error", headline: text[0] };
  if (/no results/i.test(text[0])) return { kind: "none" };
  throw new FinderChanged();
}

/** Types the person and the company into the finder. Presses nothing. */
export async function fillFinder(page: Page, name: string, company: string): Promise<void> {
  await page.waitForSelector("#fullName", { timeout: 20_000 }).catch(() => {
    throw new FinderChanged();
  });
  if (!(await page.locator("#domain").count())) throw new FinderChanged();
  await page.fill("#fullName", name);
  await page.fill("#domain", company);
}

/** The name in the finder's field and what its result box shows now. */
export async function readFinder(page: Page): Promise<{ asked: string; result: FinderResult }> {
  if (!(await page.locator("#fullName").count())) throw new FinderChanged();
  const asked = await page.inputValue("#fullName");
  const loading = (await page.locator(".email-result-avatar .spinner-border").count()) > 0;
  const lines = await page.locator(".email-finder__text").allInnerTexts();
  const chip = (await page.locator(".chip").count()) ? await page.locator(".chip").first().innerText() : null;
  return { asked, result: interpret(lines, chip, loading) };
}
