/**
 * What a company's own site says, read the way the contact checks read pages: plain requests that say what they
 * are, a second apart, never LinkedIn. The home page, its About and Careers pages, and the job board its careers
 * page links, through the board's public job list (Greenhouse, Lever, Ashby, Recruitee, Personio, Workable).
 */
import { loadHtml } from "@/lib/html";
import { isDevRole, isTech, SOFTWARE_TEXT, type Candidate } from "@/candidate/words";
import { fetchHtml, NOT_A_COMPANY_SITE, openable } from "@/contacts/check";
import type { OpenRole } from "@/db/schema";
import { Pacer } from "@/lib/pacer";
import { companyKey, htmlToText, normalize } from "@/lib/text";

/** The text of each page Claude reads, at most. */
export const PAGE_CHARS = 3000;
/** Open roles in your field kept per company. */
export const MOST_ROLES = 10;

// Hosts that are a job site, not a company: a job's link there doesn't give the company's own site.
const JOB_SITES = /(^|\.)(freehire|remoteok|weworkremotely|jobgether|indeed|stepstone|monster|totaljobs|reed|cwjobs|jobbird|nationalevacaturebank|werkzoeken|arbeitsagentur|xing|jobs\.ch|google|bing)\.[a-z.]+$/;

/** A host's own site name: "careers.acme.co.uk" gives "acme.co.uk", "jobs.acme.com" gives "acme.com". */
export function siteName(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  const two = parts.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(parts.at(-2)!) && parts.at(-1)!.length === 2;
  return parts.slice(two ? -3 : -2).join(".");
}

/**
 * Sites the company's jobs link to that look like its own: a careers subdomain or page, not a job board, an
 * applicant tracking system or a job site, and named like the company ("acme" in "careers.acme.com").
 */
export function sitesFromJobs(company: string, urls: string[]): string[] {
  const words = companyKey(company).split(" ").filter((w) => w.length >= 3);
  const out = new Set<string>();
  for (const link of urls) {
    const url = openable(link);
    if (!url) continue;
    const host = url.hostname.toLowerCase();
    if (NOT_A_COMPANY_SITE.test(host) || JOB_SITES.test(host)) continue;
    const site = siteName(host);
    const bare = site.replace(/[^a-z0-9]/g, "");
    if (words.length && (bare.includes(words.join("")) || bare.startsWith(words[0]))) out.add(site);
  }
  return [...out];
}

/** Whether a home page is this company's: its name (the cleaned name's first word, 3 letters or more) is on it or in the address. */
export function namesCompany(company: string, site: string, html: string): boolean {
  const first = companyKey(company).split(" ").find((w) => w.length >= 3);
  if (!first) return false;
  return ` ${normalize(htmlToText(html))} `.includes(` ${first} `) || site.replace(/[^a-z0-9]/g, "").includes(first);
}

const PARKED = /\b(domain (name )?(is |may be )?for sale|buy this domain|this domain is parked|domain parking|make an offer on this domain)\b/i;

/**
 * Whether a company the AI named is real enough to keep: its site loads, isn't a domain for sale, and the page (not
 * only the address, which the AI gave) names it. A page built by scripts often has only its title: that counts too.
 */
export async function checkHome(company: string, site: string, fetcher: typeof fetch, pacer: Pacer): Promise<boolean> {
  const start = openable(`https://${site}/`);
  const home = start ? await fetchHtml(fetcher, start, pacer) : null;
  if (!home?.ok) return false;
  const $ = loadHtml(home.html);
  const said = [$("title").first().text(), $('meta[property="og:site_name"]').attr("content"), $('meta[name="description"]').attr("content"), htmlToText(home.html)].filter(Boolean).join(" ");
  if (PARKED.test(said)) return false;
  const words = companyKey(company).split(" ").filter(Boolean);
  const name = words.find((w) => w.length >= 3) ?? words.join(" ");
  return !!name && ` ${normalize(said)} `.includes(` ${name} `);
}

/**
 * Whether what was read suggests it hires in your field: a role on its board, or, for software, that work named on its
 * pages. In other fields the pages may name it in a language the app can't match, so any page it could read will do.
 */
export function showsField(r: SiteReading, c: Candidate): boolean {
  const text = r.pages.map((p) => p.text).join("\n");
  return !!r.roleCount || (isTech(c) ? SOFTWARE_TEXT.test(text) : !!text.trim());
}

// The words of About and Careers links, in the languages of Europe the app meets most, without accents: `normalize` drops them.
const ABOUT = new RegExp(
  `\\b(${[
    "about( us)?|who we are|our (story|company)", // English
    "over ons|wie (zijn )?wij", // Dutch
    "uber uns|wir uber uns|unternehmen", // German
    "a propos|qui sommes nous|notre (histoire|entreprise)", // French
    "sobre (nosotros|nos)|quienes somos|quem somos", // Spanish, Portuguese
    "chi siamo", // Italian
    "om (oss|os)|tietoa meista|meista|o nas", // Swedish, Norwegian, Danish, Finnish, Polish and Czech
  ].join("|")})\\b`,
);
// An About page by its address: better than a link whose words only say "about".
const ABOUT_PATH = /\/(about|about-us|over-ons|ueber-uns|uber-uns|a-propos|qui-sommes-nous|sobre-nosotros|quienes-somos|sobre-nos|quem-somos|chi-siamo|om-oss|om-os|o-nas|who-we-are|our-story|company\/about)\/?$/i;
const CAREERS = new RegExp(
  `\\b(${[
    "careers?|jobs|vacancies|join (us|the team|our team)|work (with|at|for) us|hiring|open (roles|positions)", // English
    "vacatures?|werken bij", // Dutch
    "karriere|stellenangebote|offene stellen|stellen|arbeiten bei", // German, Danish, Norwegian
    "carrieres?|recrutement|nous rejoindre|rejoignez nous|nos offres", // French
    "empleo|trabaja con nosotros|unete|carreiras|trabalhe connosco|trabalhe conosco|junta te", // Spanish, Portuguese
    "lavora con noi|carriere|posizioni aperte", // Italian
    "karriar|jobba hos oss|lediga (jobb|tjanster)|ledige stillinger|job hos os", // Swedish, Norwegian, Danish
    "avoimet tyopaikat|toihin meille|ura|kariera|praca|oferty pracy", // Finnish, Polish, Czech
  ].join("|")})\\b`,
);

/** The About and Careers links of a home page: same site, by the link's words or address. */
export function sectionLinks(html: string, base: URL): { about: URL | null; careers: URL | null } {
  const $ = loadHtml(html);
  let about: URL | null = null;
  let careers: URL | null = null;
  const site = siteName(base.hostname);
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    const words = normalize(`${$(a).text()} ${href}`);
    let url: URL | null;
    try {
      url = openable(new URL(href, base).toString());
    } catch {
      url = null;
    }
    if (!url || url.toString() === base.toString()) return;
    const own = siteName(url.hostname) === site;
    if (!careers && CAREERS.test(words) && (own || boardIn(url.toString()))) careers = url;
    else if (own && (ABOUT_PATH.test(url.pathname) ? !about || !ABOUT_PATH.test(about.pathname) : !about && ABOUT.test(words))) about = url;
  });
  return { about, careers };
}

export type BoardKind = "greenhouse" | "lever" | "ashby" | "recruitee" | "personio" | "workable";
export interface Board {
  kind: BoardKind;
  slug: string;
  /** Lever and Greenhouse keep EU companies' boards apart. */
  eu?: boolean;
}

const BOARDS: [BoardKind, RegExp][] = [
  ["greenhouse", /(?:boards|job-boards)(\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?([a-z0-9_-]+)/i],
  ["lever", /jobs(\.eu)?\.lever\.co\/([a-z0-9._-]+)/i],
  ["ashby", /jobs\.ashbyhq\.com\/([a-z0-9._%-]+)/i],
  ["recruitee", /\/\/([a-z0-9-]+)\.recruitee\.com/i],
  ["personio", /\/\/([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/i],
  ["workable", /apply\.workable\.com\/([a-z0-9_-]+)/i],
];
const NOT_A_SLUG = /^(embed|api|v\d|jobs?|j|careers?|static|assets|favicon\.ico)$/i;

/** The job board a page or link points to, when it is one the app can read. */
export function boardIn(text: string): Board | null {
  for (const [kind, re] of BOARDS) {
    const m = re.exec(text);
    if (!m) continue;
    const eu = (kind === "greenhouse" || kind === "lever") && !!m[1];
    const slug = decodeURIComponent((kind === "greenhouse" || kind === "lever" ? m[2] : m[1]) ?? "");
    if (slug && !NOT_A_SLUG.test(slug)) return { kind, slug, ...(eu ? { eu } : {}) };
  }
  return null;
}

export const boardName = (b: Board) => `${b.kind}:${b.slug}`;

/** A board's public job list, as {title, url, location}. */
export async function readBoard(board: Board, fetcher: typeof fetch, pacer: Pacer): Promise<OpenRole[]> {
  const get = async (url: string) => {
    await pacer.wait();
    const res = await fetcher(url, { headers: { Accept: "application/json, text/xml" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return res;
  };
  const s = encodeURIComponent(board.slug);
  switch (board.kind) {
    case "greenhouse": {
      const data = (await (await get(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`)).json()) as { jobs?: { title: string; absolute_url: string; location?: { name?: string } }[] };
      return (data.jobs ?? []).map((j) => ({ title: j.title, url: j.absolute_url, location: j.location?.name ?? null }));
    }
    case "lever": {
      const data = (await (await get(`https://api${board.eu ? ".eu" : ""}.lever.co/v0/postings/${s}?mode=json`)).json()) as { text: string; hostedUrl: string; categories?: { location?: string } }[];
      return data.map((j) => ({ title: j.text, url: j.hostedUrl, location: j.categories?.location ?? null }));
    }
    case "ashby": {
      const data = (await (await get(`https://api.ashbyhq.com/posting-api/job-board/${s}`)).json()) as { jobs?: { title: string; jobUrl: string; location?: string }[] };
      return (data.jobs ?? []).map((j) => ({ title: j.title, url: j.jobUrl, location: j.location ?? null }));
    }
    case "recruitee": {
      const data = (await (await get(`https://${s}.recruitee.com/api/offers/`)).json()) as { offers?: { title: string; careers_url: string; location?: string }[] };
      return (data.offers ?? []).map((j) => ({ title: j.title, url: j.careers_url, location: j.location ?? null }));
    }
    case "personio": {
      const xml = await (await get(`https://${s}.jobs.personio.de/xml`)).text();
      const $ = loadHtml(xml, { xml: true });
      return $("position")
        .toArray()
        .map((p) => ({ title: $(p).children("name").text().trim(), url: `https://${board.slug}.jobs.personio.de/job/${$(p).children("id").text().trim()}`, location: $(p).children("office").text().trim() || null }));
    }
    case "workable": {
      const data = (await (await get(`https://apply.workable.com/api/v1/widget/accounts/${s}`)).json()) as { jobs?: { title: string; url: string; city?: string; country?: string }[] };
      return (data.jobs ?? []).map((j) => ({ title: j.title, url: j.url, location: [j.city, j.country].filter(Boolean).join(", ") || null }));
    }
  }
}

export const JUNIOR_TITLE = /\b(junior|graduate|entry[- ]level|trainee|intern(ship)?|new grad|associate (software|developer|engineer)|starter|medior)\b/i;

// Words that say a company sponsors visas or helps you move, in the languages of Europe the app meets most.
const VISA_WORDS = [
  "visa sponsorship|sponsor(s|ing)? (your |a |work )?visas?|visa (support|assistance)|help with (your )?visas?|relocation (support|package|assistance|budget|bonus)|we (help|support) (you )?(with )?relocat\\p{L}*|blue card|skilled worker visa|tier 2", // English
  "kennismigrant\\p{L}*|highly skilled migrant|30% ruling|30%-regeling", // Dutch
  "visumsunterstützung|visa-?unterstützung|unterstützung beim (visum|umzug)|umzugshilfe|umzugsunterstützung|blaue karte|blauen karte", // German
  "parrainage de visa|aide à la relocalisation|aide au déménagement|passeport talent", // French
  "patrocinio de visado|apoyo con el visado|ayuda (de|para la|a la) reubicación|apoio (ao|de) visto|apoio à relocalização", // Spanish, Portuguese
  "sponsorizzazione del visto|supporto (per il visto|al trasferimento)", // Italian
  "relocation-?paket|hjälp med (visum|flytt)|visumstøtte|hjælp til (visum|flytning)", // Swedish, Norwegian, Danish
  "wsparcie (wizowe|relokacyjne|w relokacji)|pakiet relokacyjny", // Polish
].join("|");
const VISA = new RegExp(`[^.!?\\n]{0,120}(?<![\\p{L}\\p{N}])(${VISA_WORDS})(?![\\p{L}\\p{N}])[^.!?\\n]{0,120}[.!?]?`, "iu");

/** The first sentence on a page that says it sponsors visas or helps with moving, if any. */
export function visaWords(html: string): string | null {
  const m = VISA.exec(htmlToText(html));
  return m ? m[0].replace(/\s+/g, " ").trim() : null;
}

/** A page as Claude reads it. */
export interface ReadPage {
  kind: "home" | "about" | "careers";
  url: string;
  text: string;
}

export interface SiteReading {
  /** The site checked: its home page names the company. Null when none was. */
  website: string | null;
  pages: ReadPage[];
  board: Board | null;
  /** How many roles in your field the board has open, and the first 10 of them. */
  roleCount: number | null;
  roles: OpenRole[];
  visa: { quote: string; url: string } | null;
  /** What didn't work, for the company page. */
  notes: string[];
}

/**
 * Reads a company's site: the first candidate whose home page names the company (or the one you gave: `trusted`),
 * then its About and Careers pages and the job board they link. `board` is one its own job links show already;
 * `inField` tells the roles in your field by their title.
 */
export async function readSite(
  company: string,
  candidates: string[],
  opts: { board?: Board | null; trusted?: boolean; fetcher: typeof fetch; pacer?: Pacer; inField?: (title: string) => boolean },
): Promise<SiteReading> {
  const { fetcher, pacer = new Pacer(1000, 0), inField = isDevRole } = opts;
  const out: SiteReading = { website: null, pages: [], board: opts.board ?? null, roleCount: null, roles: [], visa: null, notes: [] };
  const htmls: { kind: ReadPage["kind"]; url: URL; html: string }[] = [];
  for (const site of candidates) {
    const start = openable(`https://${site}/`);
    if (!start) continue;
    const home = await fetchHtml(fetcher, start, pacer);
    if (!home.ok) {
      out.notes.push(`${site}: ${home.why}`);
      continue;
    }
    if (!opts.trusted && !namesCompany(company, site, home.html)) {
      out.notes.push(`${site} doesn't name ${company}`);
      continue;
    }
    out.website = site;
    htmls.push({ kind: "home", url: home.url, html: home.html });
    break;
  }
  if (!out.website) {
    out.notes.push(candidates.length ? "No site that names the company" : "No website known: paste it on the company page");
  } else {
    const { about, careers } = sectionLinks(htmls[0].html, htmls[0].url);
    if (about) {
      const page = await fetchHtml(fetcher, about, pacer);
      if (page.ok) htmls.push({ kind: "about", url: page.url, html: page.html });
      else out.notes.push(`About page: ${page.why}`);
    }
    // A home page built by scripts links nothing: the usual addresses of a careers page come next.
    const tries = careers ? [careers] : [new URL("/careers", htmls[0].url), new URL("/jobs", htmls[0].url)];
    for (const url of tries) {
      const page = await fetchHtml(fetcher, url, pacer);
      if (page.ok) {
        htmls.push({ kind: "careers", url: page.url, html: page.html });
        break;
      }
      if (careers) out.notes.push(`Careers page: ${page.why}`);
    }
    if (!htmls.some((h) => h.kind === "careers") && !careers) out.notes.push("No careers page found");
    if (!htmlToText(htmls[0].html).trim()) out.notes.push("Its home page has no readable text (it is built by scripts)");
  }
  out.board ??= htmls.map((h) => boardIn(h.html) ?? boardIn(h.url.toString())).find(Boolean) ?? null;
  for (const h of htmls) {
    out.pages.push({ kind: h.kind, url: h.url.toString(), text: htmlToText(h.html).slice(0, PAGE_CHARS) });
    const quote = out.visa ? null : visaWords(h.html);
    if (quote) out.visa = { quote, url: h.url.toString() };
  }
  if (out.board) {
    try {
      const all = await readBoard(out.board, fetcher, pacer);
      // Only web links: the list comes from outside, and its links are shown as links.
      const mine = all.filter((r) => inField(r.title) && /^https?:\/\//i.test(r.url));
      out.roleCount = mine.length;
      out.roles = mine.slice(0, MOST_ROLES);
    } catch (err) {
      out.notes.push(`Job board ${boardName(out.board)}: ${(err as Error).message}`);
    }
  }
  return out;
}
