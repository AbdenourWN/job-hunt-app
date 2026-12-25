/** Which page and which sort a screen shows: from the address, or else from your last pick for that list. */
import { cookies } from "next/headers";
import { DEFAULT_PER, isPer, perCookie, type AskedPage, type ListParams } from "./pages";
import { readSort, sortCookie, type SortInfo, type SortList } from "./sort";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function askedPage(params: Params, list: ListParams): Promise<AskedPage> {
  const jar = await cookies();
  const per = [Number(one(params[list.perParam])), Number(jar.get(perCookie(list.list))?.value)].find(isPer) ?? DEFAULT_PER;
  const page = Math.floor(Number(one(params[list.pageParam]))) || 1;
  return { ...list, page, per };
}

export async function askedSort(params: Params, list: SortList): Promise<SortInfo> {
  const jar = await cookies();
  return readSort(list, one(params[list.sortParam]) || undefined, one(params[list.dirParam]) || undefined, jar.get(sortCookie(list.list))?.value);
}
