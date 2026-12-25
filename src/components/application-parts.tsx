/** An application as the screens show it: its stage badge, Gmail's suggestions, and the panel with its steps. */
import { ExternalLink, Mail } from "lucide-react";
import type { ReactNode } from "react";
import type { Application } from "@/db/applications";
import type { Email } from "@/db/emails";
import type { ApplicationStage, Move } from "@/db/schema";
import { ago, day } from "@/lib/format";
import { gmailLink } from "@/mail/google";
import { cn } from "@/lib/utils";
import { RemoveStepButton, StepForm } from "./application-form";
import { Panel, ToneBadge, TONES } from "./bits";
import { SuggestionButtons } from "./gmail-buttons";
import { STAGE_INFO } from "./stages";

export function StageBadge({ stage, on }: { stage: ApplicationStage; on?: string | null }) {
  const { label, tone, icon: Icon } = STAGE_INFO[stage];
  return (
    <ToneBadge tone={tone}>
      <Icon aria-hidden="true" />
      {label}
      {on ? ` · ${day(on)}` : ""}
    </ToneBadge>
  );
}

function OpenInGmail({ email }: { email: Email }) {
  return (
    <a href={gmailLink(email.gmailId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
      Open in Gmail
      <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  );
}

/** A Gmail suggestion: what the email says, who sent it, and Accept or Dismiss. `title` names the job, on lists of many. */
export function Suggestion({ email, title }: { email: Email; title?: string }) {
  return (
    <li className="grid animate-rise gap-2 rounded-xl bg-muted/30 p-3.5 ring-1 ring-foreground/5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Gmail suggests</span>
        <StageBadge stage={email.kind as Move} on={email.day} />
        {title && <span className="text-sm font-medium">{title}</span>}
      </div>
      {email.summary && <p className="text-sm text-foreground/90">{email.summary}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="truncate">
            {email.from.replace(/<.*>/, "").trim() || email.from} · “{email.subject}” · {day(email.receivedAt)}
          </span>
          <OpenInGmail email={email} />
        </span>
        <SuggestionButtons emailId={email.id} />
      </div>
    </li>
  );
}

/** One entry of the timeline, with its coloured dot on the line. */
function Entry({ stage, title, children }: { stage: ApplicationStage | null; title: string; children?: ReactNode }) {
  const info = stage ? STAGE_INFO[stage] : null;
  const Icon = info?.icon;
  return (
    <li className="relative animate-rise">
      <span className={cn("absolute top-0 -left-[33px] grid size-6 place-items-center rounded-full ring-4 ring-card", info ? TONES[info.tone] : TONES.gray)} aria-hidden="true">
        {Icon ? <Icon className="size-3.5" /> : <span className="size-1.5 rounded-full bg-current" />}
      </span>
      <p className="text-sm font-medium">{title}</p>
      {children}
    </li>
  );
}

/** Where an application stands since you sent it: each step and confirmation, newest last, then Gmail's suggestions and the form. */
export function ApplicationPanel({ app }: { app: Application }) {
  const { job, steps, emails, stage, pending } = app;
  const byId = new Map(emails.map((e) => [e.id, e]));
  // Confirmations and steps on one line of time.
  const entries = [
    ...emails.filter((e) => e.kind === "confirmation").map((e) => ({ at: e.receivedAt, node: (
      <Entry key={`e${e.id}`} stage="applied" title={`Applied · ${day(e.receivedAt)}`}>
        <p className="text-xs text-muted-foreground">
          Confirmed by their email “{e.subject}”. <OpenInGmail email={e} />
        </p>
      </Entry>
    ) })),
    ...steps.map((s) => {
      const email = s.emailId ? byId.get(s.emailId) : undefined;
      return { at: s.createdAt, node: (
        <Entry key={`s${s.id}`} stage={s.stage} title={`${s.stage ? STAGE_INFO[s.stage].label : "Note"}${s.day ? ` · ${day(s.day)}` : ""}`}>
          {s.note && <p className="mt-1 text-sm whitespace-pre-wrap text-foreground/90">{s.note}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {email ? (
                <span className="inline-flex items-center gap-1">
                  <Mail className="size-3" aria-hidden="true" />
                  From Gmail, accepted {ago(s.createdAt)}
                </span>
              ) : (
                `Added ${ago(s.createdAt)}`
              )}
            </span>
            {email && <OpenInGmail email={email} />}
            <RemoveStepButton id={s.id} />
          </div>
        </Entry>
      ) };
    }),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div id="application" className="scroll-mt-6">
      <Panel title="Application" description="Where it stands since you sent it. You move it along; nothing here is sent anywhere." action={<StageBadge stage={stage} />}>
        <div className="grid gap-5">
          <ol className="ml-3 grid gap-5 border-l border-foreground/10 pl-6">
            <Entry stage="sent" title={`Sent · ${day(job.sentAt!)}`}>
              <p className="text-xs text-muted-foreground">You pressed “Sent it myself” {ago(job.sentAt!)}.</p>
            </Entry>
            {entries.map((e) => e.node)}
          </ol>
          {pending.length > 0 && (
            <ul className="grid gap-2.5">
              {pending.map((e) => (
                <Suggestion key={e.id} email={e} />
              ))}
            </ul>
          )}
          {/* Keyed by the stage: after a move the form starts again, offering the next one. */}
          <StepForm key={stage} jobId={job.id} stage={stage} />
        </div>
      </Panel>
    </div>
  );
}
