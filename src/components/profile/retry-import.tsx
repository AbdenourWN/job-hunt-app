"use client";

import { Loader2 } from "lucide-react";
import { useTransition, type ReactNode } from "react";
import { retryResumeImport } from "@/app/profile-actions";
import { Button } from "@/components/ui/button";

/** Reads the same resume text again: one more AI request. */
export function RetryImportButton({ id, children }: { id: number; children: ReactNode }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(() => retryResumeImport(id))}>
      {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : children}
    </Button>
  );
}
