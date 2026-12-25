import { FileText } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ApplicationPanel } from "@/components/application-parts";
import { CompanyAvatar, EmptyNote, PageLoading, Panel, stagger, ToneBadge } from "@/components/bits";
import { sponsorInfo } from "@/components/company-stages";
import { ContactsPanel } from "@/components/contacts-panel";
import { CollapsibleCard, JobButtons } from "@/components/job-actions";
import { ChecksPanel, DetailsPanel, DroppedNotice, FitPanel, FreshnessPanel, MODES, STAGES, SummaryPanel } from "@/components/job-parts";
import { BackToList } from "@/components/list-memory";
import { candidateOf } from "@/candidate/candidate";
import { peerSearch } from "@/candidate/words";
import { applicationOf } from "@/db/applications";
import { contactCostLabel, draftCostLabel, messageCostLabel } from "@/db/activity";
import { getDb } from "@/db/client";
import { contactsOf, emailRunsOf } from "@/db/contacts";
import { draftsOf } from "@/db/drafts";
import { getJob } from "@/db/jobs";
import { registerCountriesOf, sponsorMatch } from "@/db/sponsors";
import { activeContact, activeForJob } from "@/db/runs";
import { ago, plural } from "@/lib/format";

export default function JobPage({ params }: PageProps<"/jobs/[id]">) {
  return (
    <Suspense fallback={<PageLoading title="Job" />}>
      <JobView params={params} />
    </Suspense>
  );
}

async function JobView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const db = getDb();
  const job = /^\d+$/.test(id) ? getJob(db, Number(id)) : undefined;
  if (!job) notFound();
  const drafts = draftsOf(db, job.id);
  const stage = STAGES[job.stage];
  const app = job.sentAt ? applicationOf(db, job.id) : undefined;
  const found = app && app.stage !== "rejected" ? contactsOf(db, job.id) : null;
  // Its employer on the sponsor register of the Netherlands or the UK, when the job is there.
  const listed = registerCountriesOf(job.countries).flatMap((c) => {
    const match = sponsorMatch(db, c, job.company);
    return match ? [{ ...sponsorInfo(match.sponsor, c), country: c, as: match.name }] : [];
  });

  return (
    <>
      <div className="animate-rise">
        <BackToList />
        <div className="mt-3 flex flex-col gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <CompanyAvatar company={job.company} size={52} />
            <div className="min-w-0">
              <h1 className="text-[28px] leading-tight font-bold tracking-tight">{job.title}</h1>
              <p className="mt-1 text-muted-foreground">
                {job.company}
                {job.location ? ` · ${job.location}` : ""}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <ToneBadge tone={stage.tone}>{stage.label}</ToneBadge>
                {job.workMode && <ToneBadge tone="gray">{MODES[job.workMode]}</ToneBadge>}
                {listed.map((l) => (
                  <ToneBadge key={l.country} tone={l.tone} title={`Listed as ${l.as}`}>
                    <l.icon aria-hidden="true" />
                    {l.label}
                  </ToneBadge>
                ))}
                {job.keptByYou && <ToneBadge tone="green">Kept by you</ToneBadge>}
                {job.sentAt && <ToneBadge tone="green">Sent by you {ago(job.sentAt)}</ToneBadge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <JobButtons job={{ id: job.id, title: job.title, company: job.company, url: job.url }} stage={job.stage} drafted={drafts.length > 0} sent={!!job.sentAt} draftCost={draftCostLabel(db)} />
          </div>
        </div>
      </div>

      <DroppedNotice job={job} />
      {app && <ApplicationPanel app={app} />}
      {app && app.stage !== "rejected" && (
        <ContactsPanel
          jobId={job.id}
          company={app.draft?.letter.company ?? job.company}
          peer={peerSearch(candidateOf(db))}
          found={found}
          busy={!!activeContact(db, job.id)}
          cost={contactCostLabel(db)}
          emailRuns={emailRunsOf(db, found?.people.map((p) => p.id) ?? [])}
          writing={!!activeForJob(db, "message", job.id)}
          messageCost={messageCostLabel(db)}
        />
      )}

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[3_1_520px] flex-col gap-5">
          <FitPanel job={job} />
          {!job.sentAt && <FreshnessPanel job={job} />}
          <ChecksPanel job={job} />
          {job.description ? (
            <CollapsibleCard title="The posting">
              <div className="max-h-[70vh] overflow-y-auto px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{job.description}</div>
            </CollapsibleCard>
          ) : (
            <Panel title="The posting">
              <EmptyNote title="No posting text yet">LinkedIn jobs get theirs at the free checks.</EmptyNote>
            </Panel>
          )}
        </div>
        <div className="flex min-w-0 flex-[2_1_340px] flex-col gap-5">
          <Panel title="Drafts" description={drafts.length ? "Newest first. Each opens in Review." : undefined}>
            {drafts.length ? (
              <ul className="grid gap-2">
                {drafts.map((d, i) => (
                  <li key={d.id} className="animate-rise" style={stagger(i)}>
                    <Link href={`/review/${d.id}`} className="flex items-center gap-3 rounded-lg bg-muted/40 p-3 transition-colors hover:bg-muted">
                      <span className="grid size-8 place-items-center rounded-lg bg-(--tone-violet-bg) text-(--tone-violet-fg)">
                        <FileText className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">
                          {i === 0 ? "Latest draft" : `Draft #${d.id}`} · {ago(d.createdAt)}
                        </span>
                        <span className="text-xs text-muted-foreground">{d.flags.length ? plural(d.flags.length, "flag") + " to look at" : "No flags"}</span>
                      </span>
                      {d.flags.length > 0 && <ToneBadge tone="orange">{d.flags.length}</ToneBadge>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote title="No draft yet" icon={FileText}>
                {job.stage === "dropped" ? "Restore it first." : `Draft this makes the CV, the letter and a few answers (${draftCostLabel(db)}).`}
              </EmptyNote>
            )}
          </Panel>
          <SummaryPanel job={job} />
          <DetailsPanel job={job} />
        </div>
      </div>
    </>
  );
}
