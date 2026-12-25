/**
 * Reading web pages someone else wrote. A page can be huge, or nest its tags so deeply that parsing it hangs the
 * worker (the time grows with the square of the depth), so both have a limit here: every page the app parses goes
 * through loadHtml, and one read from a site through readText too.
 */
import * as cheerio from "cheerio";

/** The most of a page the app reads. Real job and company pages are well under it. */
export const MOST_BYTES = 3_000_000;
/** Tags open inside each other. Real pages have a few dozen. */
export const MOST_DEPTH = 1_000;

/** The response's text, stopping the download once it's past the limit. */
export async function readText(res: Response, most = MOST_BYTES): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    const part = value.subarray(0, most - size);
    text += decoder.decode(part, { stream: true });
    size += part.length;
    if (size >= most) {
      await reader.cancel().catch(() => undefined);
      return text;
    }
  }
}

// Never closed, or closed by the next one: they don't nest however many there are.
const FLAT = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr", "p", "li", "dt", "dd", "tr", "td", "th", "option", "!doctype"]);

/** The HTML up to where its tags get too deep: all of it, for a real page. Goes through the text once. */
export function shallow(html: string, most = MOST_DEPTH): string {
  let depth = 0;
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at)) {
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      if (end < 0) return html;
      at = end + 3;
      continue;
    }
    const closing = html[at + 1] === "/";
    const name = /^[a-z!][^\s/>]{0,40}/i.exec(html.slice(at + (closing ? 2 : 1), at + 43))?.[0].toLowerCase();
    const end = html.indexOf(">", at);
    if (end < 0) return html;
    if (!name) {
      at += 1;
      continue;
    }
    at = end + 1;
    if (FLAT.has(name) || html[end - 1] === "/") continue;
    if (closing) depth = Math.max(0, depth - 1);
    else if (name === "script" || name === "style") {
      // Their text isn't tags, whatever it looks like.
      const stop = html.indexOf(`</${name}`, at);
      if (stop < 0) return html;
      at = html.indexOf(">", stop) + 1 || html.length;
    } else if (++depth > most) return html.slice(0, end + 1);
  }
  return html;
}

/** Parses a page, or an XML feed. Half of a character on its own (a cut emoji) makes the parser throw, so it becomes "\uFFFD" first. */
export const loadHtml = (html: string, opts?: { xml: true }): cheerio.CheerioAPI => cheerio.load(shallow(html.slice(0, MOST_BYTES).toWellFormed()), opts);
