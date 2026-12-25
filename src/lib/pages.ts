/**
 * Pages of a list: the rows-per-page choices (25 unless you pick another), the slice a page shows, and the page
 * numbers the Pager offers. Plain code, shared by the screens and the Pager.
 */
export const PER_PAGE = [10, 25, 50, 100] as const;
export const DEFAULT_PER = 25;

/** A list, and the address's names for its page and its rows per page. */
export interface ListParams {
  /** Names the cookie that remembers your rows-per-page pick for this list. */
  list: string;
  pageParam: string;
  perParam: string;
}

/** The page asked for, before it is held to the list's length. */
export interface AskedPage extends ListParams {
  page: number;
  per: number;
}

export interface PageInfo extends AskedPage {
  total: number;
}

export const perCookie = (list: string) => `jh-per-${list}`;
export const isPer = (n: number) => (PER_PAGE as readonly number[]).includes(n);

/** The page, held between the first and the list's last. */
export function clampPage(total: number, asked: AskedPage): PageInfo {
  const last = Math.max(1, Math.ceil(total / asked.per));
  return { ...asked, page: Math.min(Math.max(1, asked.page), last), total };
}

/** Where a page starts in the list. */
export const offsetOf = (info: PageInfo) => (info.page - 1) * info.per;

/** The rows one page of a list shows. */
export function slicePage<T>(rows: T[], asked: AskedPage): { rows: T[]; info: PageInfo } {
  const info = clampPage(rows.length, asked);
  return { rows: rows.slice(offsetOf(info), offsetOf(info) + info.per), info };
}

/** The page numbers to offer: the first, the last, and the ones around this page, with gaps as "…". */
export function pageNumbers(page: number, pages: number): (number | "…")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  // A gap of one page shows that page instead of "…".
  if (keep.has(3) || page === 3) keep.add(2);
  if (keep.has(pages - 2) || page === pages - 2) keep.add(pages - 1);
  const sorted = [...keep].sort((a, b) => a - b);
  return sorted.flatMap((n, i) => (i > 0 && n - sorted[i - 1] > 1 ? (["…", n] as const) : [n]));
}
