import Image from "next/image";
import { cn } from "@/lib/utils";

/** The app's logo, for beside its name. The files come from scripts/make-icons.ts. */
export function Logo({ className }: { className?: string }) {
  return <Image src="/logo-small.svg" alt="" width={36} height={36} unoptimized loading="eager" className={cn("shrink-0 rounded-[23%] shadow-[0_0_18px_-4px_var(--brand-2)]", className)} />;
}
