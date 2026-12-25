import { Briefcase, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompanyAvatar, Notice, PageLoading, ScoreRing, ToneBadge } from "@/components/bits";
import { ChoicesCard, FlagsPanel, PdfPanels, WordsPanels } from "@/components/draft-view";
import { ApplicationPanel } from "@/components/application-parts";
import { RefreshWhile } from "@/components/add-form";
import { ApplyPanel } from "@/components/apply-panel";
import { FixesPanel, SuggestFixesButton } from "@/components/fix-panel";
import { JobButtons, OtherModeButton } from "@/components/job-actions";
import { DroppedNotice } from "@/components/job-parts";
import { ListLink } from "@/components/list-memory";
import { ShortcutLink } from "@/components/shortcuts";
import { SHORTCUTS } from "@/lib/shortcuts";
import { buttonVariants } from "@/components/ui/button";
import { applicationOf } from "@/db/applications";
import { draftCostLabel, fixCostLabel } from "@/db/activity";
import { getDb } from "@/db/client";
import { getDraft, latestDraft } from "@/db/drafts";
import { latestFill } from "@/db/fills";
import { getJob } from "@/db/jobs";
import { activeFill, activeFix } from "@/db/runs";
import { canSuggest } from "@/draft/fix";
import { ago } from "@/lib/format";
import { hasDetailedCv, loadCv } from "@/profile/load";
import type { Cv } from "@/profile/cv";

export default function DraftPage({ params }: PageProps<"/review/[draftId]">) {
  return (
    <Suspense fallback={<PageLoading title="Draft" />}>
      <DraftReview params={params} />
    </Suspense>
  );
}

/** Your CV file, or null when it can't be read right now (the draft still shows). */
function cvOrNull(): Cv | null {
  try {
    return loadCv();
  } catch {
    return null;
  }
}

async function DraftReview({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  await connection();
  const db = getDb();
  const draft = /^\d+$/.test(draftId) ? getDraft(db, Number(draftId)) : undefined;
  const job = draft && getJob(db, draft.jobId);
  if (!draft || !job) notFound();
  const latest = latestDraft(db, job.id);
  // A tailored draft shows the CV written for it; any other, lines of yours.
  const cv = draft.tailored?.cv ?? cvOrNull();
  const active = activeFix(db, draft.id);
  // Fixes are for the draft you'd send: its job's latest, not sent, not dropped.
  const open = !job.sentAt && job.stage !== "dropped" && latest?.id === draft.id;

  return (
    <>
      <div className="animate-rise">
        <ListLink href="/review" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden="true" />
          Review
        </ListLink>
        <div className="mt-3 flex flex-col gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <CompanyAvatar company={draft.letter.company} size={52} />
            <div className="min-w-0">
              <h1 className="text-[28px] leading-tight font-bold tracking-tight">{draft.letter.role}</h1>
              <p className="mt-1 text-muted-foreground">
                {draft.letter.company}
                {job.location ? ` · ${job.location}` : ""}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <ToneBadge tone="violet">
                  Draft #{draft.id} · {ago(draft.createdAt)}
                </ToneBadge>
                {draft.tailored && <ToneBadge tone="green">Tailored CV</ToneBadge>}
                {draft.fixedFrom && (
                  <ToneBadge tone="blue">
                    <Link href={`/review/${draft.fixedFrom}`} className="hover:underline">
                      Fixed from #{draft.fixedFrom}
                    </Link>
                  </ToneBadge>
                )}
                {job.sentAt && <ToneBadge tone="green">Sent by you {ago(job.sentAt)}</ToneBadge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {job.fit && <ScoreRing score={job.fit.score} size={44} />}
            <ShortcutLink href={`/jobs/${job.id}`} shortcut={SHORTCUTS.jobPage} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Briefcase aria-hidden="true" />
              Job page
            </ShortcutLink>
            <JobButtons job={{ id: job.id, title: job.title, company: job.company, url: job.url }} stage={job.stage} drafted sent={!!job.sentAt} draftCost={draftCostLabel(db)} />
            {open && (draft.tailored || hasDetailedCv()) && <OtherModeButton key={draft.id} id={job.id} tailored={!!draft.tailored} cost={draftCostLabel(db)} />}
          </div>
        </div>
      </div>

      <DroppedNotice job={job} />
      {latest && latest.id !== draft.id && (
        <Notice tone="orange">
          This is an older draft.{" "}
          <Link href={`/review/${latest.id}`} className="font-semibold underline underline-offset-4">
            Open the latest one
          </Link>
        </Notice>
      )}

      <RefreshWhile active={!!active} />
      <FlagsPanel flags={draft.flags} action={open && cv && canSuggest(draft, cv) ? <SuggestFixesButton draftId={draft.id} cost={fixCostLabel(db)} again={!!draft.fixes} busy={!!active} /> : undefined} />
      {draft.fixes && latest && <FixesPanel key={draft.fixes.at} draftId={draft.id} latestId={latest.id} fixes={draft.fixes} open={open} busy={!!active} />}
      {job.stage !== "dropped" && <ApplyPanel job={job} draft={draft} fill={latestFill(db, job.id)} active={activeFill(db, draft.id)} />}
      {job.sentAt && <ApplicationPanel app={applicationOf(db, job.id)} />}
      <PdfPanels draft={draft} />
      <WordsPanels draft={draft} name={cv?.name ?? ""} />
      <ChoicesCard draft={draft} cv={cv} />
    </>
  );
}
