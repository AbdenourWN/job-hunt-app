"use client";

import { useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";

/**
 * Tabs whose open tab is in the address (?tab=…), so reloading, Back and a list's pages keep it. Switching is
 * instant: every tab's content is on the page already; only the address changes. Key it by `value` so a link to
 * another tab opens that one.
 */
export function UrlTabs({ value, param = "tab", className, children }: { value: string; param?: string; className?: string; children: ReactNode }) {
  const [current, setCurrent] = useState(value);
  return (
    <Tabs
      value={current}
      onValueChange={(v) => {
        setCurrent(String(v));
        const url = new URL(window.location.href);
        url.searchParams.set(param, String(v));
        window.history.replaceState(null, "", url);
      }}
      className={className}
    >
      {children}
    </Tabs>
  );
}
