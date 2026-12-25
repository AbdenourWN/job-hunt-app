"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useTransition, type MouseEvent } from "react";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { pageNumbers, PER_PAGE, perCookie, type PageInfo } from "@/lib/pages";
import { cn } from "@/lib/utils";

const PER_ITEMS = PER_PAGE.map((n) => ({ value: String(n), label: String(n) }));

/** Remembers your rows-per-page pick for a list, for a year. */
function rememberPer(list: string, n: number) {
  document.cookie = `${perCookie(list)}=${n}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * The bar under a list: which rows show ("26–50 of 157"), Rows per page, and the pages. The page and the rows
 * per page go in the address; your rows-per-page pick is remembered for this list. Hidden while the whole list
 * fits in the smallest page.
 */
export function Pager({ info, className }: { info: PageInfo; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const ref = useRef<HTMLDivElement>(null);
  const [pending, start] = useTransition();
  const { page, per, total, pageParam, perParam, list } = info;
  if (total <= PER_PAGE[0]) return null;
  const pages = Math.ceil(total / per);

  const href = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };
  const go = (url: string) => {
    // Back to the top of this list, when it starts above the screen.
    const box = ref.current?.parentElement;
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: "start", behavior: "smooth" });
    start(() => router.push(url, { scroll: false }));
  };
  const link = (n: number) => href({ [pageParam]: n === 1 ? null : String(n) });
  const open = (e: MouseEvent, n: number) => {
    e.preventDefault();
    if (n !== page && n >= 1 && n <= pages) go(link(n));
  };
  const from = (page - 1) * per + 1;
  const to = Math.min(page * per, total);

  return (
    <div ref={ref} aria-busy={pending} className={cn("flex flex-wrap items-center justify-between gap-x-5 gap-y-3 transition-opacity", pending && "opacity-60", className)}>
      <div className="flex items-center gap-4 text-sm text-muted-foreground">
        <span className="tabular-nums">
          {from}–{to} of {total}
        </span>
        <span className="flex items-center gap-2">
          <label htmlFor={`per-${list}-${pageParam}`}>Rows per page</label>
          <Select
            items={PER_ITEMS}
            value={String(per)}
            onValueChange={(v) => {
              const n = Number(v);
              if (!n || n === per) return;
              rememberPer(list, n);
              go(href({ [perParam]: String(n), [pageParam]: null }));
            }}
          >
            <SelectTrigger id={`per-${list}-${pageParam}`} size="sm" className="w-20 bg-card/80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PER_ITEMS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>
      </div>
      {pages > 1 && (
        <Pagination className="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious href={link(Math.max(1, page - 1))} onClick={(e) => open(e, page - 1)} aria-disabled={page === 1} className={cn(page === 1 && "pointer-events-none opacity-40")} />
            </PaginationItem>
            {pageNumbers(page, pages).map((n, i) => (
              <PaginationItem key={`${n}-${i}`}>
                {n === "…" ? (
                  <PaginationEllipsis />
                ) : (
                  <PaginationLink href={link(n)} onClick={(e) => open(e, n)} isActive={n === page} className="tabular-nums">
                    {n}
                  </PaginationLink>
                )}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext href={link(Math.min(pages, page + 1))} onClick={(e) => open(e, page + 1)} aria-disabled={page === pages} className={cn(page === pages && "pointer-events-none opacity-40")} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
