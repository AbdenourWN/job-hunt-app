"use client";
/** The buttons of the parts you can set up later. */
import { ArrowRight, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { confirmAuto } from "@/app/setup-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PRIMARY = "h-12 gap-2 rounded-[10px] px-5.5 text-base font-semibold";

/** Looks at the checks again: after installing something outside the app. */
export function CheckAgain() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(() => router.refresh())} className="h-11 w-fit gap-2 rounded-[10px] px-4 text-[15px]">
      <RefreshCw className={cn("size-4", pending && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {pending ? "Checking…" : "Check again"}
    </Button>
  );
}

/** The way out of an optional part. Its panels save by themselves; the automatic tasks count as set once you've seen them. */
export function DoneButton({ auto, done }: { auto: boolean; done: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!auto)
    return (
      <Link href="/setup" className={cn(buttonVariants(), PRIMARY)}>
        {done ? "Done" : "Finish later"}
        <ArrowRight className="size-5" aria-hidden="true" />
      </Link>
    );
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          await confirmAuto();
          router.push("/setup");
        })
      }
      className={PRIMARY}
    >
      {pending && <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      Done
      {!pending && <ArrowRight className="size-5" aria-hidden="true" />}
    </Button>
  );
}
