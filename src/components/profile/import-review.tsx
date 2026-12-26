"use client";

import { Loader2, Save } from "lucide-react";
import Link from "next/link";
import { Problems, useStep } from "@/components/setup/step";
import { Button, buttonVariants } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ReviewData } from "@/profile/review-data";
import { cn } from "@/lib/utils";
import { ResumeReview, useReview, type Target } from "./resume-review";

/** An imported resume in Settings: check it, pick where yours and the resume's differ, and save all of it with one button. */
export function ImportReview({ data, backHref }: { data: ReviewData; backHref: string }) {
  const review = useReview(data);
  const step = useStep("import", review.save, backHref);
  const detailed = review.target === "detailed";
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <p className="text-[15px] font-semibold">Where should it go?</p>
        <ToggleGroup value={[review.target]} onValueChange={(v) => v[0] && review.aim(v[0] as Target)} variant="outline" aria-label="Where it goes">
          <ToggleGroupItem value="cv" className="h-10 px-3.5">
            My CV
          </ToggleGroupItem>
          <ToggleGroupItem value="detailed" className="h-10 px-3.5">
            My detailed resume
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-sm text-muted-foreground">{detailed ? "The long version tailored CVs are written from. New lines are added to the jobs you already have." : "The one-page CV whose lines drafts choose from."}</p>
      </div>
      <Problems problems={step.problems} />
      <ResumeReview review={review} />
      <div data-setup-bar="" className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-2xl border bg-popover px-4 py-3 shadow-lg">
        <p className="mr-auto text-sm text-muted-foreground">Saves your profile and {detailed ? "detailed resume" : "CV"} together. The old versions are kept.</p>
        <Link href={backHref} className={cn(buttonVariants({ variant: "ghost" }), "h-11 px-4")}>
          Cancel
        </Link>
        <Button disabled={step.pending} onClick={step.submit} className="h-11 gap-2 px-5 text-[15px] font-semibold">
          {step.pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save aria-hidden="true" />}
          {step.pending ? "Saving…" : "Save everything"}
        </Button>
      </div>
    </div>
  );
}
