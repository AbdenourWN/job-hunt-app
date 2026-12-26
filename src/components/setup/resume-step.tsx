"use client";

import { FileCheck2, RefreshCw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { ResumeDrop } from "@/components/profile/resume-drop";
import { ResumeReview, useReview } from "@/components/profile/resume-review";
import { forSetup, type ReviewRow } from "@/profile/review";
import type { ReviewData } from "@/profile/review-data";
import { Hint, StepPage, useStep } from "./step";

const BASE = "/setup?step=resume";
const link = "font-medium text-primary hover:underline";
/** What a CV and profile can't do without: open from the start when you write them by hand. */
const NEEDED: ReviewRow[] = ["person", "background", "skills", "summaries", "profile"];

interface Way {
  back: string | null;
  next: string;
  label?: string;
}

/** Step 2 before a resume is read: the box to drop it in, or, when there's one already, how it's going (`children`). */
export function ResumeStart({ back, next, label, waiting, children }: Way & { waiting?: boolean; children?: ReactNode }) {
  const step = useStep("resume", async () => [waiting ? { field: "", text: "Your resume is still being read. This page goes on by itself." } : { field: "resume-file", text: "Add your resume, or write it here instead." }], next);
  return (
    <StepPage title="Add your resume" lead="The AI reads it and fills in your profile and CV for you." step={step} back={back} label={label} hint={<Hint>{waiting ? "Reading your resume." : "Add your resume to continue."}</Hint>}>
      <div className="grid gap-4">
        {children}
        {!waiting && <ResumeDrop reviewBase={`${BASE}&import=`} error={step.at("resume-file")} onStart={() => step.clear("resume-file")} />}
        <p className="flex items-start gap-2.5 text-[15px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          Your file stays on this computer. Only the AI you picked reads its text, in one request.
        </p>
        <p className="text-[15px] text-muted-foreground">
          {waiting ? "Wrong file?" : "No resume?"}{" "}
          <Link href={waiting ? `${BASE}&new=1` : `${BASE}&write=1`} className={link}>
            {waiting ? "Use another one" : "Write it here instead"}
          </Link>
        </p>
      </div>
    </StepPage>
  );
}

/** Step 2 once there is something to check: what the AI read, your saved files, or blank pages to fill in. */
export function ResumeCheck({ back, next, label, data, from, name }: Way & { data: ReviewData; from: { kind: "read"; source: string; when: string } | { kind: "saved" } | { kind: "blank" }; name: string }) {
  const blank = from.kind === "blank";
  const start = useMemo(() => forSetup(data, blank), [data, blank]);
  const review = useReview(start, { open: blank ? NEEDED : [], keep: `resume.${name}` });
  const step = useStep("resume", review.save, next);
  const words = {
    read: { title: "Is this right?", lead: "Here is what the AI found. Edit anything that's wrong, then save it all at once." },
    saved: { title: "Your resume", lead: "Your profile and CV as they are saved. Change what you like." },
    blank: { title: "Write your resume here", lead: "The five open parts are needed: you, your experience in one line, skills, a summary and a few notes. The rest is optional." },
  }[from.kind];
  return (
    <StepPage {...words} step={step} back={back} label={label} hint="Saves your profile and CV together">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {from.kind === "read" && (
            <>
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-(--tone-green-bg) px-3 py-1 text-[13px] font-semibold text-(--tone-green-fg)">
                <FileCheck2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{from.source}</span>
              </span>
              <span className="text-sm text-muted-foreground">Read {from.when}</span>
            </>
          )}
          <Link href={`${BASE}&new=1`} className="ml-auto flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
            <RefreshCw className="size-4" aria-hidden="true" />
            {from.kind === "read" ? "Use another file" : "Read a resume file instead"}
          </Link>
        </div>
        <ResumeReview review={review} asked />
      </div>
    </StepPage>
  );
}
