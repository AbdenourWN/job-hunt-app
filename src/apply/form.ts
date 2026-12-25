/**
 * Reading and filling a form page in the apply browser. It types into fields, picks options, attaches files
 * and opens dropdowns to read them: it never clicks a button or a link and never presses Enter, so it can't
 * send the form or move to another page. The one press: a SuccessFactors attach tile's "+", which only opens
 * the popup holding its file input.
 */
import type { Frame, Locator, Page } from "playwright-core";
import { COMBO_OPTIONS, MARK_FILE_INPUTS, OUTLINE, PICK_OPTION, READ_FORM, READ_VALUES, SF_UPLOADED } from "./page-scripts";
import type { FormField, Planned } from "./plan";

/** A field and the frame it lives in (a form can sit in an iframe, as Greenhouse's embedded boards do). */
export interface PageField extends FormField {
  frame: Frame;
}

const CHALLENGE = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|captcha/i;
const call = (script: string, arg: unknown) => `(${script})(${JSON.stringify(arg)})`;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True when the page carries a CAPTCHA or a bot check (you solve it; the app never does). */
export const hasChallenge = (page: Page) => page.frames().some((f) => CHALLENGE.test(f.url()));

/** Every field of the page, in all its frames, with the options of each dropdown opened once to read them. */
export async function readForm(page: Page): Promise<PageField[]> {
  const out: PageField[] = [];
  let start = 1;
  for (const frame of page.frames()) {
    if (CHALLENGE.test(frame.url())) continue;
    const fields = ((await frame.evaluate(call(READ_FORM, start)).catch(() => [])) as FormField[]) ?? [];
    out.push(...fields.map((f) => ({ ...f, frame })));
    start += fields.length;
  }
  for (const f of out.filter((x) => x.kind === "combobox")) f.options = (await comboOptions(f)) ?? undefined;
  return out;
}

const field = (f: PageField, part?: number) => f.frame.locator(`[data-jh="${f.n}${part === undefined ? "" : `:${part}`}"]`);

/** Opens a dropdown, reads its choices and closes it. Null when it shows none until you type (a place search). */
async function comboOptions(f: PageField): Promise<string[] | null> {
  try {
    await field(f).click({ timeout: 3000 });
    await pause(250);
    const options = (await f.frame.evaluate(call(COMBO_OPTIONS, f.n))) as string[] | null;
    await field(f).press("Escape").catch(() => undefined);
    return options?.length ? options : null;
  } catch {
    return null;
  }
}

/** Ticks a radio or checkbox: through its own click when the site hides the real input behind a styled one. */
async function tick(box: Locator, on: boolean) {
  try {
    await box.setChecked(on, { timeout: 2000 });
  } catch {
    await box.evaluate((el: HTMLInputElement, want: boolean) => {
      if (el.checked !== want) el.click();
    }, on);
  }
}

/**
 * A SuccessFactors tile: its "+" opens a popup ("Upload from Device") holding a file input, which uploads the file
 * as soon as it gets one, as when you pick it yourself. Waits up to 20 seconds for the tile's tick.
 */
async function attachThroughPopup(f: PageField, file: string) {
  await f.frame.evaluate(call(MARK_FILE_INPUTS, null));
  await field(f).click({ timeout: 3000 });
  const input = f.frame.locator("input[type='file']:not([data-jh-old])").first();
  await input.waitFor({ state: "attached", timeout: 5000 }).catch(() => {
    throw new Error("its upload popup didn't open");
  });
  await input.setInputFiles(file, { timeout: 5000 });
  await f.frame.waitForFunction(call(SF_UPLOADED, f.n), undefined, { timeout: 20_000, polling: 250 }).catch(() => undefined);
  // The popup can stay open over the next tile: close it.
  if (await input.isVisible().catch(() => false)) await input.press("Escape").catch(() => undefined);
}

/** Puts one value in one field. Throws, with a short reason, when the page doesn't take it. */
export async function fillField(f: PageField, value: string | string[]) {
  const one = Array.isArray(value) ? value[0] : value;
  const many = Array.isArray(value) ? value : [value];
  const box = field(f);
  switch (f.kind) {
    case "file":
      if (f.opener) return attachThroughPopup(f, one);
      await box.setInputFiles(one, { timeout: 5000 });
      return;
    case "select":
      await box.selectOption(f.multiple ? many.map((label) => ({ label })) : { label: one }, { timeout: 3000 });
      return;
    case "radio": {
      const i = f.options?.indexOf(one) ?? -1;
      if (i < 0) throw new Error(`no option "${one}"`);
      await tick(field(f, i), true);
      return;
    }
    case "checkbox":
      if (!f.multiple) return tick(box, /^(yes|true|on)$/i.test(one));
      for (const v of many) {
        const i = f.options?.indexOf(v) ?? -1;
        if (i < 0) throw new Error(`no option "${v}"`);
        await tick(field(f, i), true);
      }
      return;
    case "combobox": {
      await box.click({ timeout: 3000 });
      const typed = await box.evaluate((el) => el.tagName === "INPUT");
      if (typed) await box.fill(one, { timeout: 3000 });
      // A place search fetches its choices as you type: give it up to 2 seconds.
      for (let i = 0; i < 8; i++) {
        await pause(250);
        if (await f.frame.evaluate(call(PICK_OPTION, [f.n, one]))) return;
      }
      await box.press("Escape").catch(() => undefined);
      if (typed) await box.fill("").catch(() => undefined);
      throw new Error(`no choice matches "${one}"`);
    }
    default:
      await box.fill(one, { timeout: 3000 });
  }
}

/** What each field holds now, by its number. `attached` is the name of the file each file field was given. */
export async function readValues(fields: PageField[], attached: Record<string, string | null>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const frame of new Set(fields.map((f) => f.frame))) {
    const ns = fields.filter((f) => f.frame === frame).map((f) => f.n);
    const values = ((await frame.evaluate(call(READ_VALUES, [ns, attached])).catch(() => ({}))) ?? {}) as Record<string, string | null>;
    for (const n of ns) out.set(n, values[n] ?? null);
  }
  return out;
}

/** Outlines every field on the page in its colour. */
export async function outline(fields: PageField[], plan: Map<string, Planned>) {
  for (const frame of new Set(fields.map((f) => f.frame))) {
    const colours = Object.fromEntries(fields.filter((f) => f.frame === frame && plan.has(f.n)).map((f) => [f.n, plan.get(f.n)!.colour]));
    await frame.evaluate(call(OUTLINE, colours)).catch(() => undefined);
  }
}
