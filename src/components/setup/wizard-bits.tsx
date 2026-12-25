"use client";

import { ArrowLeft, ArrowRight, Check, Loader2, PartyPopper, RefreshCw, SkipForward, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { testAi } from "@/app/ai-actions";
import { confirmStep, finishSetup, seeStep } from "@/app/setup-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SetupStep } from "@/setup/state";

const brandButton = "bg-brand font-semibold text-primary-foreground shadow-[0_0_22px_-6px_var(--brand-2)] transition-[filter,box-shadow,transform] hover:bg-brand hover:brightness-110 hover:shadow-[0_0_28px_-4px_var(--brand-2)] active:translate-y-px";

/** Moves focus to the step's heading when the step changes, so a screen reader starts there. */
export function FocusHeading({ id }: { id: string }) {
  useEffect(() => {
    document.getElementById(id)?.focus({ preventScroll: false });
  }, [id]);
  return null;
}

/**
 * The step's way on: Back, then Continue once the step works, "Confirm and continue" for what you confirm (searches,
 * places, automatic tasks), or Skip for an optional step that isn't set up. Opening the next step marks this one seen.
 */
export function StepFooter({ step, prev, next, ok, required, confirm, blocked }: { step: SetupStep; prev: string | null; next: string; ok: boolean; required: boolean; confirm?: "search" | "places" | "auto"; blocked: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (doConfirm: boolean) =>
    start(async () => {
      if (doConfirm && confirm) await confirmStep(confirm);
      await seeStep(step);
      router.push(`/setup?step=${next}`);
    });
  // A step you confirm counts once confirmed: what's there may already be right.
  const canGo = confirm ? !blocked : ok;

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-foreground/5 pt-5">
      {prev && (
        <Link href={`/setup?step=${prev}`} className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft aria-hidden="true" />
          Back
        </Link>
      )}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
        {!required && !ok && !confirm && (
          <Button variant="outline" disabled={pending} onClick={() => go(false)}>
            <SkipForward aria-hidden="true" />
            Skip for now
          </Button>
        )}
        {required && !canGo && blocked && <span className="text-sm text-muted-foreground">{blocked}</span>}
        {(canGo || required) && (
          <Button size="lg" disabled={pending || !canGo} onClick={() => go(true)} className={brandButton}>
            {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : confirm ? <Check aria-hidden="true" /> : null}
            {confirm ? "Confirm and continue" : "Continue"}
            {!pending && !confirm && <ArrowRight aria-hidden="true" />}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Looks at the step's checks again: after installing something outside the app. */
export function CheckAgain() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => start(() => router.refresh())}>
      <RefreshCw className={cn(pending && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {pending ? "Checking…" : "Check again"}
    </Button>
  );
}

/** One tiny question to the AI that scores jobs: when it answers, the AI step is done. */
export function TestAi({ provider, model, label }: { provider: string; model: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await testAi({ provider, model });
            setResult(r);
            if (r.ok) router.refresh();
          })
        }
        className={brandButton}
      >
        {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Zap aria-hidden="true" />}
        {pending ? "Asking…" : `Test ${label}`}
      </Button>
      <p role="status" className="text-sm empty:hidden">
        {result && <span className={result.ok ? "text-(--tone-green-fg)" : "text-(--tone-red-fg)"}>{result.ok ? `It answered. ${result.message}.` : result.message}</span>}
      </p>
    </div>
  );
}

/** Finishes setup and opens the app, with a short celebration; or says what's still missing. */
export function FinishButton({ ready }: { ready: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);

  if (done)
    return (
      <div role="status" className="grid justify-items-center gap-4 py-4 text-center">
        <span className="relative grid size-20 place-items-center rounded-full bg-brand text-primary-foreground shadow-[0_0_48px_-8px_var(--brand-2)] animate-rise">
          <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full bg-(--brand-2)/30 motion-reduce:hidden [animation-iteration-count:2]" />
          <PartyPopper className="size-9" aria-hidden="true" />
        </span>
        <p className="font-heading text-2xl font-semibold">You&apos;re all set</p>
        <p className="max-w-md text-sm text-muted-foreground">The Inbox is next: press Collect now there to bring in your first jobs.</p>
        <Link href="/" className={cn(buttonVariants({ size: "lg" }), brandButton)}>
          Open the app
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    );

  return (
    <div className="grid gap-2">
      <Button
        size="lg"
        disabled={pending || !ready}
        onClick={() =>
          start(async () => {
            const left = await finishSetup();
            setMissing(left);
            if (!left.length) setDone(true);
            else router.refresh();
          })
        }
        className={cn("justify-self-start", brandButton)}
      >
        {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Check aria-hidden="true" />}
        Finish setup
      </Button>
      {missing.length > 0 && (
        <p role="alert" className="text-sm text-(--tone-red-fg)">
          Still needed: {missing.join(", ")}.
        </p>
      )}
    </div>
  );
}
