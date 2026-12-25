"use client";

/**
 * The buttons of features that lack some setup. The server says which are closed (src/setup/gates.ts); a closed
 * feature's button becomes a link to the setup step that opens it, so nothing ends in an error you can't act on.
 */
import { Lock } from "lucide-react";
import Link from "next/link";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Feature } from "@/setup/checks";
import type { ClosedFeature, ClosedFeatures } from "@/setup/gates";

let current: ClosedFeatures = {};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const NONE: ClosedFeatures = {};

/** Hands the page's buttons what the server found. The app's layout and the setup wizard each render one. */
export function GateSync({ closed }: { closed: ClosedFeatures }) {
  useEffect(() => {
    if (JSON.stringify(closed) === JSON.stringify(current)) return;
    current = closed;
    for (const listener of listeners) listener();
  }, [closed]);
  return null;
}

/** What this feature still needs, or undefined when it is open. */
export function useClosed(feature: Feature): ClosedFeature | undefined {
  return useSyncExternalStore(subscribe, () => current, () => NONE)[feature];
}

export const setupLink = (closed: ClosedFeature) => `/setup?step=${closed.step}`;

interface LockedProps {
  label: string;
  size?: "default" | "sm" | "lg";
  className?: string;
}

/** Its button when the feature is open; when it's closed, a locked link that says what to set up. */
export function Gated({ feature, children, ...locked }: LockedProps & { feature: Feature; children: ReactNode }) {
  const closed = useClosed(feature);
  return closed ? <LockedButton closed={closed} {...locked} /> : children;
}

/** What stands in for a closed feature's button. */
export function LockedButton({ closed, label, size = "default", className }: LockedProps & { closed: ClosedFeature }) {
  return (
    <Link
      href={setupLink(closed)}
      title={closed.why}
      className={cn(buttonVariants({ variant: "outline", size }), "border-dashed bg-transparent text-muted-foreground transition-colors hover:border-(--brand-1)/50 hover:text-foreground", className)}
    >
      <Lock aria-hidden="true" />
      {label}
      <span className="text-xs font-normal">needs {closed.needs}</span>
    </Link>
  );
}
