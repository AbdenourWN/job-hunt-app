/** The panels a job shows: on its own page and on the Add a job page. */
import { Ban, Check, CircleAlert, Clock, ExternalLink as LinkIcon, Flag, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { Job } from "@/db/jobs";
import type { JobStage } from "@/db/schema";
import { WEIGHTS } from "@/fit/prompt";
import { ago, day } from "@/lib/format";
import { countryName } from "@/lib/places";
import { cn } from "@/lib/utils";
import { EmptyNote, Notice, Panel, ScoreRing, scoreTone, TONES, ToneBadge, type Tone } from "./bits";

export const STAGES: Record<JobStage, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "gray" },
  checked: { label: "Checked", tone: "blue" },
  scored: { label: "Scored", tone: "blue" },
  drafted: { label: "Drafted", tone: "violet" },
  dropped: { label: "Dropped", tone: "red" },
};
export const SOURCES: Record<string, string> = { freehire: "freehire", linkedin: "LinkedIn", web: "Pasted link" };
export const MODES = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;
const DROPPED_BY = { check: "the checks", fit: "the fit check", you: "you", duplicate: "the duplicate check" };

/** Why a job is dropped, and who dropped it. */
export function DroppedNotice({ job }: { job: Job }) {
  if (job.stage !== "dropped") return null;
  return (
    <Notice tone="red">
      Dropped by {job.droppedBy ? DROPPED_BY[job.droppedBy] : "an earlier version of the app"}: {job.dropReason ?? "no reason saved"}. Restore it to bring it back.
    </Notice>
  );
}

function SubScore({ label, value, weight }: { label: string; value: number; weight: number }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {value} <span className="text-xs">· counts {Math.round(weight * 100)}%</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full animate-in rounded-full duration-700 slide-in-from-left" style={{ width: `${value}%`, background: `var(--tone-${scoreTone(value)}-fg)` }} />
      </div>
    </div>
  );
}

/** The fit check's answer: the score, its three parts, why, and what's missing. */
export function FitPanel({ job }: { job: Job }) {
  const fit = job.fit;
  if (!fit) {
    return (
      <Panel title="Fit check">
        <EmptyNote title="Not scored yet">{job.stage === "new" ? "The free checks run first, then the fit check scores it." : "The next fit check scores it."}</EmptyNote>
      </Panel>
    );
  }
  return (
    <Panel title="Fit check" description={`${fit.model}, ${ago(fit.at)}`}>
      <div className="flex flex-wrap items-center gap-6">
        <ScoreRing score={fit.score} size={88} />
        <div className="grid min-w-[240px] flex-1 gap-3">
          <SubScore label="Skills" value={fit.skills} weight={WEIGHTS.skills} />
          <SubScore label="Level" value={fit.level} weight={WEIGHTS.level} />
          <SubScore label="Direction" value={fit.direction} weight={WEIGHTS.direction} />
        </div>
      </div>
      {fit.dealBreaker && (
        <div className="mt-4">
          <Notice tone="red">
            Deal-breaker: {fit.dealBreaker}
            {job.keptByYou ? ". Kept because you restored or added it." : ""}
          </Notice>
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <List title="Why" icon={Check} tone="green" items={fit.reasons} empty="No reason given" />
        <List title="Gaps" icon={CircleAlert} tone="orange" items={fit.gaps} empty="None found" />
      </div>
    </Panel>
  );
}

function List({ title, icon: Icon, tone, items, empty }: { title: string; icon: typeof Check; tone: Tone; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {items.length ? (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li key={item} className="flex gap-2 text-sm leading-snug">
              <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", TONES[tone])}>
                <Icon className="size-3" aria-hidden="true" />
              </span>
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

/** Every free check result, with the words that triggered it. */
const READ_FROM = { freehire: "freehire's record", linkedin: "LinkedIn's page", posting: "the posting alone" };

/** Whether the job is still open, as the freshness check last found: the chance, and what it was judged on. */
export function FreshnessPanel({ job }: { job: Job }) {
  const f = job.freshness;
  if (!f) {
    return (
      <Panel title="Still open?">
        <EmptyNote title="Not looked at yet">The daily freshness check looks at every job in play.</EmptyNote>
      </Panel>
    );
  }
  const tone: Tone = f.odds >= 70 ? "green" : f.odds >= 50 ? "orange" : "red";
  return (
    <Panel title="Still open?" description={`From ${READ_FROM[f.read]}, ${ago(f.at)}`}>
      <div className="flex flex-wrap items-center gap-5">
        <div className="grid gap-1">
          <span className="text-3xl font-bold tabular-nums" style={{ color: `var(--tone-${tone}-fg)` }}>
            {f.odds}%
          </span>
          <span className="text-xs text-muted-foreground">chance it is still open</span>
        </div>
        <div className="h-2 min-w-[160px] flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full animate-in rounded-full duration-700 slide-in-from-left" style={{ width: `${Math.max(f.odds, 2)}%`, background: `var(--tone-${tone}-fg)` }} />
        </div>
      </div>
      <ul className="mt-4 grid gap-2">
        {f.signals.map((s) => (
          <li key={s} className="flex gap-2 text-sm leading-snug">
            <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", TONES[f.proof && s === f.proof ? "red" : "gray"])}>
              <Clock className="size-3" aria-hidden="true" />
            </span>
            {s}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function ChecksPanel({ job }: { job: Job }) {
  const results = job.checks;
  return (
    <Panel title="Free checks" description={job.checkedAt ? `Read the whole posting ${ago(job.checkedAt)}` : "Not run yet"}>
      {results.length ? (
        <ul className="grid gap-2.5">
          {results.map((r) => {
            const keptDrop = r.effect === "drop" && job.stage !== "dropped";
            return (
              <li key={`${r.rule}-${r.label}`} className="flex gap-3 rounded-lg bg-muted/40 p-3">
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", TONES[r.effect === "drop" ? "red" : "orange"])}>
                  {r.effect === "drop" ? <Ban className="size-3.5" aria-hidden="true" /> : <Flag className="size-3.5" aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {r.label}
                    <ToneBadge tone={r.effect === "drop" ? "red" : "orange"} className="h-5 text-[11px]">
                      {keptDrop ? "Would drop · kept by you" : r.effect === "drop" ? "Dropped it" : "Flag"}
                    </ToneBadge>
                  </p>
                  {r.evidence && <p className="mt-1 text-sm break-words text-muted-foreground">“{r.evidence}”</p>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : job.checkedAt ? (
        <p className="flex items-center gap-2 text-sm text-(--tone-green-fg)">
          <ShieldCheck className="size-4" aria-hidden="true" />
          Nothing found: no deal-breaker, nothing to flag.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">They run on the next check.</p>
      )}
    </Panel>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** What the sources say about the job, and when the app saw it. */
export function DetailsPanel({ job }: { job: Job }) {
  const d = job.details;
  return (
    <Panel title="Details">
      <dl className="divide-y divide-border/60">
        <Row label="Place">
          {job.location ?? "-"}
          {job.countries.length > 0 && <span className="block text-xs text-muted-foreground">{job.countries.map(countryName).join(", ")}</span>}
        </Row>
        {job.workMode && <Row label="Work mode">{MODES[job.workMode]}</Row>}
        {d.remoteNote && <Row label="Remote from">{d.remoteNote}</Row>}
        {job.seniority && <Row label="Seniority">{job.seniority}</Row>}
        {d.employmentType && <Row label="Type">{d.employmentType}</Row>}
        {d.salary && <Row label="Salary">{d.salary}</Row>}
        <Row label="Source">
          <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            {SOURCES[job.source] ?? job.source}: {host(job.url)}
            <LinkIcon className="size-3" aria-hidden="true" />
          </a>
        </Row>
        {job.alsoAt.length > 0 && (
          <Row label="Also at">
            <span className="flex flex-col gap-1">
              {job.alsoAt.map((a) => (
                <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                  {host(a.url)}
                </a>
              ))}
            </span>
          </Row>
        )}
        {job.postedAt && (
          <Row label="Posted">
            {day(job.postedAt)} <span className="text-muted-foreground">· {ago(job.postedAt)}</span>
          </Row>
        )}
        <Row label="First seen">{day(job.firstSeenAt)}</Row>
        <Row label="Last seen">{day(job.lastSeenAt)}</Row>
        {job.sentAt && <Row label="Sent by you">{day(job.sentAt)}</Row>}
      </dl>
    </Panel>
  );
}

/** freehire's short summary and requirements, when it gave them. */
export function SummaryPanel({ job }: { job: Job }) {
  const d = job.details;
  if (!d.summary && !d.requirements?.length) return null;
  return (
    <Panel title="In short">
      {d.summary && <p className="text-sm leading-relaxed">{d.summary}</p>}
      {d.requirements?.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {d.requirements.map((r) => (
            <li key={r.text}>
              <ToneBadge tone={r.priority === "required" ? "blue" : "gray"} title={r.priority}>
                {r.text}
              </ToneBadge>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
