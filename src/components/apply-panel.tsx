/** The Apply panel of a draft: fill its form in the apply browser, see what went where, then send it yourself. */
import { ExternalLink } from "lucide-react";
import type { Draft } from "@/db/drafts";
import type { Fill } from "@/db/fills";
import type { Job } from "@/db/jobs";
import type { Run } from "@/db/runs";
import type { FilledField } from "@/db/schema";
import { ago } from "@/lib/format";
import { isLinkedIn } from "@/lib/text";
import { cn } from "@/lib/utils";
import { RefreshWhile } from "./add-form";
import { FillButtons, SaveAnswerButton } from "./apply-buttons";
import { Notice, Panel, ToneBadge } from "./bits";
import { SentButton } from "./job-actions";

const DOT: Record<FilledField["colour"], string> = { green: "bg-(--tone-green-fg)", amber: "bg-(--tone-orange-fg)", red: "bg-(--tone-red-fg)" };
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** One field of the report: its colour, name, what went in and where it came from. */
function FieldRow({ f }: { f: FilledField }) {
  return (
    <li className={cn("grid grid-cols-[12px_minmax(0,1fr)] gap-3 rounded-lg p-3", f.colour === "green" ? "bg-muted/30" : f.colour === "amber" ? "bg-(--tone-orange-bg)" : "bg-(--tone-red-bg)")}>
      <span className={cn("mt-1.5 size-2.5 rounded-full", DOT[f.colour])} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {f.label}
          {f.required && <span className="text-(--tone-red-fg)"> *</span>}
          <span className="ml-2 text-xs font-normal text-muted-foreground">{f.kind}</span>
        </p>
        {f.value && <p className="mt-0.5 line-clamp-4 text-sm break-words whitespace-pre-wrap text-foreground/90">{f.value}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-xs text-muted-foreground">{f.note}</span>
          {f.savable && f.value && <SaveAnswerButton question={f.label} answer={f.value} />}
        </div>
      </div>
    </li>
  );
}

export function ApplyPanel({ job, draft, fill, active }: { job: Job; draft: Draft; fill: Fill | undefined; active: Run | undefined }) {
  const linkedIn = isLinkedIn(job.url);
  const count = (c: FilledField["colour"]) => fill?.fields.filter((f) => f.colour === c).length ?? 0;
  return (
    <Panel
      title="Apply"
      description={
        linkedIn
          ? "Open the posting, press Apply there and follow it to the company's form, then press Fill the page I'm on. The app never sends it, and LinkedIn's own Easy Apply stays yours to do."
          : "The app fills the form in the apply browser and never presses Submit: you read it there, fix anything, and submit it yourself."
      }
    >
      <RefreshWhile active={!!active} />
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FillButtons jobId={job.id} draftId={draft.id} targetId={fill?.targetId ?? null} linkedIn={linkedIn} busy={!!active} />
          <div className="flex flex-wrap items-center gap-2.5">
            <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              The posting
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
            <SentButton id={job.id} sent={!!job.sentAt} />
          </div>
        </div>
        {active && <p className="text-sm text-muted-foreground">{active.progress?.label ?? "Waiting for the worker"}…</p>}
        {fill && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>
                Filled {ago(fill.createdAt)} on {host(fill.url)}
              </span>
              {fill.fields.length > 0 && (
                <>
                  <ToneBadge tone="green">{count("green")} from your files</ToneBadge>
                  <ToneBadge tone="orange">{count("amber")} to read</ToneBadge>
                  <ToneBadge tone="red">{count("red")} for you</ToneBadge>
                </>
              )}
            </div>
            {fill.draftId && fill.draftId !== draft.id && <Notice tone="orange">This form was filled from draft #{fill.draftId}, so it still has that draft&apos;s words and files. Fill it again to use this one.</Notice>}
            {fill.note && <Notice tone="orange">{fill.note}</Notice>}
            {fill.fields.length > 0 && (
              <ul className="grid gap-2">
                {fill.fields.map((f, i) => (
                  <FieldRow key={`${f.label}-${i}`} f={f} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
