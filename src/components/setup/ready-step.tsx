"use client";

import { CircleCheck, CircleDashed, Pencil, ShieldCheck, Signpost } from "lucide-react";
import Link from "next/link";
import { finishSetup } from "@/app/setup-actions";
import { StepPage, useStep } from "./step";

export interface ReadyRow {
  href: string;
  title: string;
  about: string;
  ok: boolean;
}

/** What each part of setup holds, each with its way back in. */
export function PartRows({ rows }: { rows: ReadyRow[] }) {
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {rows.map((r) => (
        <li key={r.href} className="flex items-center gap-4 px-4 py-3 sm:px-5">
          {r.ok ? <CircleCheck className="size-5.5 shrink-0 text-(--tone-green-fg)" aria-hidden="true" /> : <CircleDashed className="size-5.5 shrink-0 text-(--tone-orange-fg)" aria-hidden="true" />}
          <div className="min-w-0 flex-1 text-[15px]">
            <h2 className="font-sans font-semibold">
              {r.title}
              <span className="sr-only">{r.ok ? ": done" : ": not done yet"}</span>
            </h2>
            <p className="break-words text-muted-foreground">{r.about}</p>
          </div>
          <Link href={r.href} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-primary hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <Pencil className="size-4" aria-hidden="true" />
            {r.ok ? "Edit" : "Set up"}
            <span className="sr-only">{`: ${r.title}`}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Step 5: everything the app needs works, and the button that opens it. */
export function ReadyStep({ name, rows, back }: { name: string; rows: ReadyRow[]; back: string }) {
  const step = useStep("ready", finishSetup, "/");
  return (
    <StepPage title={name ? `You're ready, ${name}` : "You're ready"} lead="Everything the app needs is set up." step={step} back={back} label="Open the app">
      <div className="grid gap-4">
        <PartRows rows={rows} />
        <p className="flex items-start gap-3 rounded-xl border border-(--tone-green-fg)/25 bg-(--tone-green-bg) px-4 py-3.5 text-[15px]">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-(--tone-green-fg)" aria-hidden="true" />
          <span>
            <b>You stay in charge.</b> The app never sends an application or an email without you.
          </span>
        </p>
        <p className="flex items-start gap-3 px-4 text-[15px] text-muted-foreground">
          <Signpost className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          Next, a short tour shows you what each part does.
        </p>
      </div>
    </StepPage>
  );
}
