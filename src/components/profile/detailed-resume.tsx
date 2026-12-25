"use client";

import { Copy, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { saveCvMode } from "@/app/profile-actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { CvMode } from "@/db/settings";
import type { CvForm } from "@/profile/cv-form";
import { CvEditor } from "./cv-editor";

/** Whether new drafts write the CV for each job. Off until a detailed resume is saved. */
function ModeSwitch({ mode, ready }: { mode: CvMode; ready: boolean }) {
  const [on, setOn] = useState(mode === "tailored");
  const [pending, start] = useTransition();
  const change = (next: boolean) => {
    setOn(next);
    start(async () => {
      if (!(await saveCvMode(next ? "tailored" : "lines"))) setOn(!next);
    });
  };
  return (
    <section aria-labelledby="tailored-title" className="grid gap-2 rounded-xl border border-(--brand-1)/25 bg-(--glow) p-4">
      <Label htmlFor="tailored-on" className="cursor-pointer text-base font-semibold">
        <Switch id="tailored-on" checked={on} disabled={!ready || pending} onCheckedChange={change} aria-describedby="tailored-about" />
        <span id="tailored-title">Write a CV for each job</span>
      </Label>
      <div id="tailored-about" className="grid gap-1.5 text-sm text-muted-foreground">
        <p>On: each draft gets a new one-page CV written from your detailed resume for that job. Off: drafts choose lines from your CV, in your exact words.</p>
        <p>
          A rewritten line may only say what your own lines say. One that adds a number, a tool or a bigger role is thrown out and your words are used. Review shows each line beside yours, and can
          draft again the other way.
        </p>
        {!ready && <p className="font-medium text-foreground">Save your detailed resume below to switch it on.</p>}
      </div>
    </section>
  );
}

/** Your detailed resume: everything you've done, at any length, for the AI to write each job's CV from. Your CV stays as it is. */
export function DetailedResume({ cv, detailed, inFile, mode }: { cv: CvForm; detailed: CvForm | null; inFile: CvForm | null; mode: CvMode }) {
  const [copied, setCopied] = useState(false);
  const initial = detailed ?? (copied ? cv : null);
  return (
    <div className="grid gap-4">
      <ModeSwitch mode={mode} ready={!!inFile} />
      {initial ? (
        <CvEditor detailed initial={initial} saved={inFile} />
      ) : (
        <section aria-labelledby="detailed-empty" className="grid justify-items-start gap-3 rounded-xl border border-dashed p-5">
          <h3 id="detailed-empty" className="flex items-center gap-2 font-semibold">
            <Sparkles className="size-4 text-(--brand-2)" aria-hidden="true" />
            Write down everything you&apos;ve done
          </h3>
          <p className="max-w-prose text-sm text-muted-foreground">
            Two or three pages, or more: every job and project, each tool, number and result, and the basics you&apos;d normally leave out. Nobody receives it as it is: the AI picks what each job asks for.
          </p>
          <Button onClick={() => setCopied(true)} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
            <Copy aria-hidden="true" />
            Start from my CV
          </Button>
          <p className="text-sm text-muted-foreground">Have a long resume already? Import it above, and choose &quot;My detailed resume&quot; when it&apos;s read.</p>
        </section>
      )}
    </div>
  );
}
