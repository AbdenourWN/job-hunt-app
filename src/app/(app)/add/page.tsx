import { Ban, Check, ChevronRight, Link2, Loader2, Minus, Send, X } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AddForm, DraftAnyway, RefreshWhile } from "@/components/add-form";
import { CompanyAvatar, EmptyNote, Notice, PageHeader, PageLoading, Panel, ScoreRing, stagger, ToneBadge } from "@/components/bits";
import { FlagsPanel, PdfPanels, WordsPanels } from "@/components/draft-view";
import { ApplyPanel } from "@/components/apply-panel";
import { JobButtons } from "@/components/job-actions";
import { ChecksPanel, FitPanel, STAGES } from "@/components/job-parts";
import { Card } from "@/components/ui/card";
import { draftCostLabel } from "@/db/activity";
import { getDb } from "@/db/client";
import { latestDraft } from "@/db/drafts";
import { latestFill } from "@/db/fills";
import { getJob, type Job } from "@/db/jobs";
import { activeFill, countOfKind, draftRunFor, getRun, recentRuns, type Run } from "@/db/runs";
import { Pager } from "@/components/pager";
import { clampPage, offsetOf, type PageInfo } from "@/lib/pages";
import { askedPage } from "@/lib/pages-server";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { loadCv } from "@/profile/load";

type Params = Record<string, string | string[] | undefined>;
type StepState = "done" | "now" | "waiting" | "failed" | "skipped";

const busy = (run: Run | undefined) => run?.status === "queued" || run?.status === "running";

export default function AddPage({ searchParams }: PageProps<"/add">) {
  return (
    <Suspense fallback={<PageLoading title="Add a job" />}>
      <Add searchParams={searchParams} />
    </Suspense>
  );
}

function Steps({ steps }: { steps: { label: string; state: StepState; note?: string }[] }) {
  const ICONS = { done: Check, now: Loader2, waiting: Minus, failed: X, skipped: Ban };
  return (
    <ol className="flex flex-wrap items-start gap-y-4">
      {steps.map((s, i) => {
        const Icon = ICONS[s.state];
        return (
          <li key={s.label} className="flex min-w-[150px] flex-1 items-start gap-3">
            <div className="flex flex-1 flex-col items-start gap-2">
              <div className="flex w-full items-center gap-3">
                <span
                  className={cn(
                    "relative grid size-9 shrink-0 place-items-center rounded-full ring-1 transition-colors",
                    s.state === "done" && "bg-(--tone-green-bg) text-(--tone-green-fg) ring-(--tone-green-fg)/30",
                    s.state === "now" && "bg-brand text-primary-foreground ring-transparent shadow-[0_0_24px_-4px_var(--brand-2)]",
                    s.state === "waiting" && "bg-muted text-muted-foreground ring-foreground/10",
                    s.state === "failed" && "bg-(--tone-red-bg) text-(--tone-red-fg) ring-(--tone-red-fg)/30",
                    s.state === "skipped" && "bg-(--tone-orange-bg) text-(--tone-orange-fg) ring-(--tone-orange-fg)/30",
                  )}
                >
                  {s.state === "now" && <span className="absolute inset-0 animate-ping rounded-full bg-(--brand-2) opacity-30" aria-hidden="true" />}
                  <Icon className={cn("relative size-4", s.state === "now" && "animate-spin")} aria-hidden="true" />
                </span>
                {i < steps.length - 1 && (
                  <span className={cn("h-0.5 flex-1 rounded-full", s.state === "done" ? "bg-(--tone-green-fg)/50" : "bg-muted")} aria-hidden="true" />
                )}
              </div>
              <div className="pr-3">
                <p className={cn("text-sm font-semibold", s.state === "waiting" && "text-muted-foreground")}>{s.label}</p>
                {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Where the posting came from, for the first step. */
function readFrom(run: Run, job: Job): string {
  if (job.foundByRun !== run.id) return "Already in your jobs";
  if (run.params.text) return "From your text";
  return job.source === "linkedin" ? "From LinkedIn" : "From the job page";
}

/** The run you're following: its steps, then the job's checks, score and draft as each one lands. */
function Following({ run, job }: { run: Run; job: Job | undefined }) {
  const db = getDb();
  const draft = job ? latestDraft(db, job.id) : undefined;
  const draftRun = job ? draftRunFor(db, job.id) : undefined;
  const failed = run.status === "failed";
  const blocker = job && (job.checks.find((c) => c.effect === "drop")?.label ?? job.fit?.dealBreaker);
  const fresh = draft && (!draftRun || draft.runId === draftRun.id || !busy(draftRun));

  const steps: { label: string; state: StepState; note?: string }[] = [
    { label: "Read the posting", state: job ? "done" : failed ? "failed" : busy(run) ? "now" : "waiting", note: job ? readFrom(run, job) : undefined },
    {
      label: "Free checks",
      state: job?.checkedAt ? "done" : failed && job ? "failed" : job ? "now" : "waiting",
      note: job?.checkedAt ? (job.checks.length ? `${job.checks.length} to look at` : "Nothing found") : undefined,
    },
    { label: "Fit check", state: job?.fit ? "done" : failed && job ? "failed" : job?.checkedAt ? "now" : "waiting", note: job?.fit ? `Score ${job.fit.score}` : undefined },
    {
      label: "Draft",
      state: fresh ? "done" : busy(draftRun) ? "now" : draftRun?.status === "failed" ? "failed" : run.status === "done" && blocker ? "skipped" : "waiting",
      note: fresh ? ago(draft!.createdAt) : busy(draftRun) ? "About 40 seconds" : undefined,
    },
  ];

  let name = "";
  try {
    name = loadCv().name;
  } catch {
    // The letter text then shows without your name; the PDFs have it.
  }

  return (
    <>
      <RefreshWhile active={busy(run) || busy(draftRun)} />
      <Card className="animate-rise gap-4 px-5 py-5">
        <Steps steps={steps} />
        {run.summary && !busy(run) && <p className="text-sm text-muted-foreground">{run.summary}.</p>}
      </Card>

      {failed && (
        <>
          <Notice tone="red">{run.error}</Notice>
          {!job && (
            <Panel title="Paste the posting instead" description="Give its title, company and text, and the app carries on from there.">
              <AddForm initialUrl={String(run.params.url ?? "")} needText />
            </Panel>
          )}
        </>
      )}
      {draftRun?.status === "failed" && !fresh && <Notice tone="red">The draft failed: {draftRun.error}</Notice>}

      {job && (
        <Card className="animate-rise flex-row flex-wrap items-center gap-4 px-5 py-4">
          {job.fit && <ScoreRing score={job.fit.score} size={52} />}
          <CompanyAvatar company={job.company} size={44} />
          <div className="min-w-[220px] flex-1">
            <Link href={`/jobs/${job.id}`} className="text-lg leading-snug font-semibold hover:text-primary">
              {job.title}
            </Link>
            <p className="text-sm text-muted-foreground">
              {job.company}
              {job.location ? ` · ${job.location}` : ""}
            </p>
          </div>
          <ToneBadge tone={STAGES[job.stage].tone}>{STAGES[job.stage].label}</ToneBadge>
          <div className="flex flex-wrap gap-2.5">
            <JobButtons job={{ id: job.id, title: job.title, company: job.company, url: job.url }} stage={job.stage} drafted={!!draft} sent={!!job.sentAt} draftCost={draftCostLabel(db)} />
          </div>
        </Card>
      )}

      {job && run.status === "done" && blocker && !draft && !busy(draftRun) && (
        <div className="flex animate-rise flex-wrap items-center gap-3 rounded-xl bg-(--tone-orange-bg) px-4 py-3 text-(--tone-orange-fg)">
          <p className="min-w-[240px] flex-1 text-sm">
            <span className="font-semibold">Stopped before the draft:</span> {blocker}. Draft it anyway if it doesn&apos;t matter to you.
          </p>
          <DraftAnyway id={job.id} draftCost={draftCostLabel(db)} />
        </div>
      )}

      {job && (job.fit || job.checkedAt) && (
        <div className="flex flex-wrap items-start gap-5">
          <div className="min-w-0 flex-[3_1_480px]">
            <FitPanel job={job} />
          </div>
          <div className="min-w-0 flex-[2_1_340px]">
            <ChecksPanel job={job} />
          </div>
        </div>
      )}

      {job && draft && fresh && (
        <>
          <FlagsPanel flags={draft.flags} />
          <PdfPanels draft={draft} />
          <WordsPanels draft={draft} name={name} />
          <ApplyPanel job={job} draft={draft} fill={latestFill(db, job.id)} active={activeFill(db, draft.id)} />
        </>
      )}
    </>
  );
}

/** The jobs you added, newest first, each reopening its run here. */
function Recent({ runs, current, info }: { runs: Run[]; current: number | null; info: PageInfo }) {
  const db = getDb();
  if (!runs.length) return null;
  return (
    <Panel title="Added by you" description="Newest first. Each one opens here again.">
      <ul className="grid gap-2">
        {runs.map((run, i) => {
          const job = typeof run.params.jobId === "number" ? getJob(db, run.params.jobId) : undefined;
          return (
            <li key={run.id} className="animate-rise" style={stagger(i)}>
              <Link
                href={`/add?run=${run.id}`}
                className={cn("group/item flex items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-muted", run.id === current ? "bg-muted" : "bg-muted/40")}
              >
                {job?.fit ? <ScoreRing score={job.fit.score} size={36} /> : <span className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground"><Link2 className="size-4" aria-hidden="true" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{job ? job.title : String(run.params.url ?? "")}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {job ? job.company : run.status === "failed" ? "Couldn't be read" : "Reading…"} · {ago(run.queuedAt)}
                  </span>
                </span>
                {job?.sentAt ? (
                  <ToneBadge tone="green">
                    <Send className="size-3" aria-hidden="true" />
                    Sent
                  </ToneBadge>
                ) : job ? (
                  <ToneBadge tone={STAGES[job.stage].tone}>{STAGES[job.stage].label}</ToneBadge>
                ) : (
                  <ToneBadge tone={run.status === "failed" ? "red" : "gray"}>{run.status === "failed" ? "Failed" : "Waiting"}</ToneBadge>
                )}
                <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover/item:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
      <Pager info={info} className="pt-3" />
    </Panel>
  );
}

async function Add({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const runId = Number(Array.isArray(params.run) ? params.run[0] : params.run);
  const run = Number.isInteger(runId) ? getRun(db, runId) : undefined;
  const followed = run?.kind === "add" ? run : undefined;
  const job = followed && typeof followed.params.jobId === "number" ? getJob(db, followed.params.jobId) : undefined;
  const added = clampPage(countOfKind(db, "add"), await askedPage(params, { list: "added", pageParam: "page", perParam: "per" }));
  const recent = recentRuns(db, "add", added.per, offsetOf(added));

  return (
    <>
      <PageHeader title="Add a job" description="Paste a job's link: the app reads it, checks it, scores it and drafts your application, all on this page. About $0.07 a job." />
      <Card className="relative animate-rise overflow-hidden px-5 py-5">
        <span aria-hidden="true" className="pointer-events-none absolute -top-24 -left-16 size-72 rounded-full bg-(--glow) blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -right-10 -bottom-28 size-72 rounded-full bg-(--glow-2) blur-3xl" />
        <div className="relative">
          <AddForm key={followed?.id ?? "new"} />
          <p className="mt-3 text-xs text-muted-foreground">
            Works with LinkedIn, Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Teamtailor, Recruitee and most company job pages. A job you add is kept: the checks flag it but never drop it.
          </p>
        </div>
      </Card>
      {followed ? (
        <Following run={followed} job={job} />
      ) : (
        !recent.length && (
          <EmptyNote title="No job added yet" icon={Link2}>
            Paste a link above to start.
          </EmptyNote>
        )
      )}
      <Recent runs={recent} current={followed?.id ?? null} info={added} />
    </>
  );
}
