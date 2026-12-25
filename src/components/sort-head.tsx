"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { TableHead } from "@/components/ui/table";
import { nextDir, sortCookie, sortValue, type Dir, type SortInfo } from "@/lib/sort";
import { cn } from "@/lib/utils";

/** Remembers your sort for a list, for a year. */
function rememberSort(list: string, key: string, dir: Dir) {
  document.cookie = `${sortCookie(list)}=${sortValue(key, dir)}; path=/; max-age=31536000; samesite=lax`;
}

/** A sortable column's name: a click sorts by it, the next one turns it round. The arrow shows the way it is sorted. */
export function SortButton({ sort, column, align = "left", children }: { sort: SortInfo; column: string; align?: "left" | "right"; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, start] = useTransition();
  const active = sort.key === column;
  const Arrow = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  const click = () => {
    const dir = nextDir(sort, column);
    rememberSort(sort.list, column, dir);
    const next = new URLSearchParams(search.toString());
    for (const page of sort.pageParams) next.delete(page);
    next.set(sort.sortParam, column);
    next.set(sort.dirParam, dir);
    start(() => router.push(`${pathname}?${next}`, { scroll: false }));
  };
  return (
    <button
      type="button"
      onClick={click}
      className={cn(
        "group/sort -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        align === "right" && "flex-row-reverse",
        active ? "text-foreground" : "text-muted-foreground",
        pending && "opacity-60",
      )}
    >
      {children}
      <Arrow className={cn("size-3.5 shrink-0", active ? "text-(--brand-1)" : "opacity-40 group-hover/sort:opacity-80")} aria-hidden="true" />
    </button>
  );
}

/** A table header cell that sorts its column. */
export function SortHead({ sort, column, className, align, children }: { sort: SortInfo; column: string; className?: string; align?: "left" | "right"; children: ReactNode }) {
  const way = sort.key !== column ? "none" : sort.dir === "asc" ? "ascending" : "descending";
  return (
    <TableHead aria-sort={way} className={cn(align === "right" && "text-right", className)}>
      <SortButton sort={sort} column={column} align={align}>
        {children}
      </SortButton>
    </TableHead>
  );
}
