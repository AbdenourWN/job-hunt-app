import { CircleAlert, Loader2, RotateCcw } from "lucide-react";
import { RefreshWhile } from "@/components/add-form";
import { RetryImportButton } from "./retry-import";

/** While the AI reads a resume: the page looks again by itself. */
export function ImportReading({ source, label }: { source: string; label: string }) {
  return (
    <div role="status" className="grid min-h-64 animate-rise content-center justify-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
      <RefreshWhile active />
      <span className="grid size-15 place-items-center rounded-2xl bg-primary/15 text-primary">
        <Loader2 className="size-7 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      </span>
      <p className="font-heading text-[21px] font-semibold break-words">{source === "Pasted text" ? "Your resume" : source}</p>
      <p className="text-muted-foreground">{label}. It usually takes under a minute.</p>
    </div>
  );
}

/** When a resume couldn't be read: why, and trying the same text again. */
export function ImportFailed({ id, error }: { id: number; error: string }) {
  return (
    <div className="grid animate-rise justify-items-start gap-4 rounded-2xl border border-(--tone-red-fg)/40 bg-card p-5">
      <p role="alert" className="flex items-start gap-2.5 text-[15px]">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-(--tone-red-fg)" aria-hidden="true" />
        <span className="min-w-0 break-words">
          <span className="font-semibold">Your resume couldn&apos;t be read.</span> {error}
        </span>
      </p>
      <RetryImportButton id={id}>
        <RotateCcw aria-hidden="true" />
        Try again
      </RetryImportButton>
    </div>
  );
}
