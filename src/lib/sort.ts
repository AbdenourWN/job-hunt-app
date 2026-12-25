/**
 * Sorting a list by a column. Every list starts newest first; a click on a column's header sorts by it and a second
 * click turns it round. The column and the way go in the address, and your last pick is remembered for each list.
 * Plain code, shared by the screens and the headers.
 */
export type Dir = "asc" | "desc";

/** A list that sorts: what its columns are, and what the address calls them. */
export interface SortList {
  /** Names the cookie that remembers your pick. */
  list: string;
  sortParam: string;
  dirParam: string;
  /** The list's pages in the address: a new sort starts again at the first. */
  pageParams: string[];
  /** Each sortable column and the way it sorts first: dates and scores newest or highest, words A to Z. */
  columns: Record<string, Dir>;
  /** The column a list starts with, its first way. */
  fallback: string;
}

/** The sort a screen shows. */
export interface SortInfo extends SortList {
  key: string;
  dir: Dir;
}

export const sortCookie = (list: string) => `jh-sort-${list}`;
export const sortValue = (key: string, dir: Dir) => `${key}:${dir}`;

/** What the address asks for, or else your last pick, or else the list's own start. Anything unknown is left out. */
export function readSort(list: SortList, asked: string | undefined, askedDir: string | undefined, remembered: string | undefined): SortInfo {
  const [lastKey, lastDir] = (remembered ?? "").split(":");
  const key = [asked, lastKey, list.fallback].find((k): k is string => !!k && k in list.columns)!;
  const way = asked === key ? askedDir : lastKey === key ? lastDir : undefined;
  return { ...list, key, dir: way === "asc" || way === "desc" ? way : list.columns[key] };
}

/** The way a click on a column sorts: the other way when it is the sorted column, else the column's first way. */
export const nextDir = (sort: SortInfo, column: string): Dir => (sort.key === column ? (sort.dir === "asc" ? "desc" : "asc") : sort.columns[column]);

type Sortable = string | number | null | undefined;

/** The rows by the sort's column. Blanks go last either way; rows that tie keep their order. */
export function sorted<T>(rows: T[], sort: Pick<SortInfo, "key" | "dir">, values: Record<string, (row: T) => Sortable>): T[] {
  const value = values[sort.key];
  if (!value) return rows;
  const way = sort.dir === "asc" ? 1 : -1;
  const blank = (v: Sortable) => v === null || v === undefined || v === "";
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
    return way * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { sensitivity: "base", numeric: true }));
  });
}
