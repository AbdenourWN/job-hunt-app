import { loadHtml } from "./html";

/** A web page's HTML as plain text: one line per paragraph or list item, list items starting with "- ". */
export function htmlToText(html: string): string {
  const $ = loadHtml(html);
  $("script, style, noscript").remove();
  $("br").replaceWith("\n");
  $("li").each((_, el) => {
    $(el).prepend("\n- ");
  });
  $("p, div, section, h1, h2, h3, h4, h5, h6, ul, ol, tr").each((_, el) => {
    $(el).append("\n\n");
  });
  return $.root()
    .text()
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lowercase, no accents, punctuation as spaces: "Société Générale" and "societe generale" compare equal. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

// Legal forms and filler that change between sites for the same company.
const COMPANY_NOISE =
  /\b(inc|incorporated|ltd|limited|llc|llp|plc|gmbh|ag|kg|se|bv|nv|sa|sas|sarl|srl|spa|ab|as|oy|oyj|aps|sp z o o|co|corp|corporation|company|group|holding|holdings|international)\b/g;

// Gender tags and work-mode notes that some sites add to titles: "(m/f/d)", "(all genders)", "- Remote".
const TITLE_NOISE =
  /\b(m f d|m w d|f m d|f m x|m f x|w m d|d f m|h f|f h|m f|all genders?|gn|remote|hybrid|on site|onsite|full time|part time)\b/g;

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** A company's name, cleaned: "Acme GmbH" and "ACME" give "acme". Dots go first, so "S.A." reads as "sa". */
export const companyKey = (company: string) => squash(normalize(company.replace(/\./g, "")).replace(COMPANY_NOISE, " "));

/** A title, cleaned: "Backend Engineer (m/f/d)" and "backend engineer" give "backend engineer". */
export const titleKey = (title: string) => squash(normalize(title).replace(TITLE_NOISE, " "));

/**
 * The key that makes the same job found on two sites one row: company, title and country, cleaned.
 * "Acme GmbH" + "Backend Engineer (m/f/d)" + "de" and "ACME" + "Backend Engineer" + "de" share a key.
 * Titles reworded by a job site are caught by sameJobTitle (src/lib/titles.ts) instead.
 */
export function jobKey(company: string, title: string, country: string | null): string {
  return `${companyKey(company)}|${titleKey(title)}|${country ?? ""}`;
}

/** A link without tracking parameters (utm_…, refId, trackingId) or a #fragment, so one posting has one link. */
export function cleanUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|ref|tracking|position$|pagenum$|trk)/i.test(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    return u.toString();
  } catch {
    return url;
  }
}

/** Whether a link is LinkedIn's: there Easy Apply is yours, and the app fills nothing. */
export function isLinkedIn(url: string): boolean {
  try {
    return /(^|\.)linkedin\.com$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}
