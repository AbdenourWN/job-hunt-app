"use client";

/** Settings: the guided tour again, from its first stop. This time it can be closed. */
import { Loader2, Signpost } from "lucide-react";
import { useTransition } from "react";
import { replayTour } from "@/app/tour-actions";
import { Button } from "@/components/ui/button";

export function ReplayTourButton() {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="lg" className="h-10 px-4" disabled={pending} onClick={() => start(() => replayTour())}>
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Signpost aria-hidden="true" />}
      Replay the tour
    </Button>
  );
}
