"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useSyncExternalStore, type ComponentProps } from "react";
import { isList, keepScroll, LIST_NAMES, NO_MEMORY, parseMemory, readMemory, saveList, subscribeLists, takeScroll, withSaved } from "@/lib/list-memory";

// The server can't see this browser's storage: it draws plain links, and the saved places fill in once the page is live.
const useMemory = () => parseMemory(useSyncExternalStore(subscribeLists, readMemory, () => NO_MEMORY));

/** A link into a list, which opens it where you left it. Anything else it links to is left as it is. */
export function ListLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return <Link {...rest} href={withSaved(href, useMemory().queries)} />;
}

/** The way back from a job's page: to the list you came from, where you left it. `to` names the list instead (a company's page goes back to Companies). */
export function BackToList({ to }: { to?: string } = {}) {
  const { last, queries } = useMemory();
  const path = to ?? last ?? "/";
  return (
    <Link href={withSaved(path, queries)} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" aria-hidden="true" />
      {LIST_NAMES[path]}
    </Link>
  );
}

function Tracker() {
  const pathname = usePathname();
  const router = useRouter();
  const query = useSearchParams().toString();
  const justOpened = useRef(true);

  // Keeps each list's place. Opening the app itself on a plain list goes back to where you left it.
  useEffect(() => {
    if (!isList(pathname)) return;
    const saved = parseMemory(readMemory()).queries[pathname];
    if (justOpened.current && !query && saved) {
      router.replace(`${pathname}?${saved}`, { scroll: false });
      return;
    }
    justOpened.current = false;
    saveList(pathname, query);
  }, [pathname, query, router]);

  // A link out of a list notes how far down you were; coming back to that list puts you there again.
  useEffect(() => {
    if (!isList(pathname)) return;
    const y = takeScroll(pathname);
    let frame = 0;
    let tries = 0;
    // The list may still be arriving: wait up to about 2 seconds for the page to be tall enough.
    const place = () => {
      if (document.documentElement.scrollHeight - window.innerHeight >= y! - 1 || ++tries > 120) window.scrollTo({ top: y!, behavior: "instant" });
      else frame = requestAnimationFrame(place);
    };
    if (y) frame = requestAnimationFrame(place);

    const leaving = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (link && link.pathname !== pathname) keepScroll(pathname, window.scrollY);
    };
    document.addEventListener("click", leaving, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("click", leaving, true);
    };
  }, [pathname]);

  return null;
}

/** Follows the address for every list. Once, in the layout; it draws nothing. */
export function ListMemory() {
  return (
    <Suspense fallback={null}>
      <Tracker />
    </Suspense>
  );
}
