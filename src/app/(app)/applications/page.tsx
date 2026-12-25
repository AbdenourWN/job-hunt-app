import { ChevronRight, Mail, Scale, SearchX, Send } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StageBadge, Suggestion } from "@/components/application-parts";
import { CompanyAvatar, EmptyNote, PageHeader, PageLoading, Panel, stagger, StatTile, ToneBadge } from "@/components/bits";
import { CheckGmailButton } from "@/components/gmail-buttons";
import { FilterBar } from "@/components/job-actions";
import { ListLink } from "@/components/list-memory";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { STAGE_INFO } from "@/components/stages";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { applications, filterApplications, QUIET_DAYS, type Application, type ApplicationFilters } from "@/db/applications";
import { getDb } from "@/db/client";
import { activeRun, lastEnded } from "@/db/runs";
import { APPLICATION_STAGES, type ApplicationStage } from "@/db/schema";
import { autoOn, getSetting } from "@/db/settings";
import { ago, day, plural } from "@/lib/format";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { sorted, type SortList } from "@/lib/sort";

export default function ApplicationsPage({ searchParams }: PageProps<"/applications">) {
  return (
    <Suspense fallback={<PageLoading title="Applications" />}>
      <Applications searchParams={searchParams} />
    </Suspense>
  );
}

const HINTS: Record<ApplicationStage, string> = {
  sent: "no confirmation yet",
  applied: "they confirmed they got it",
  heard: "they wrote back",
  interview: "talks going",
  offer: "an offer made",
  rejected: "closed",
};

const companyOf = (app: Application) => app.draft?.letter.company ?? app.job.company;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const SORT: SortList = { list: "applications", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { sent: "desc", updated: "desc", job: "asc", stage: "asc" }, fallback: "sent" };
const BY = {
  sent: (a: Application) => a.job.sentAt,
  updated: (a: Application) => a.lastAt,
  job: (a: Application) => a.job.title,
  stage: (a: Application) => APPLICATION_STAGES.indexOf(a.stage),
};

function Row({ app, index }: { app: Application; index: number }) {
  const { job, steps, stage } = app;
  const move = steps.findLast((s) => s.stage);
  const note = steps.findLast((s) => s.note)?.note;
  return (
    <TableRow className="group/row relative animate-rise" style={stagger(index)}>
      <TableCell className="py-3 pl-4 whitespace-normal">
        <div className="flex items-center gap-3">
          <CompanyAvatar company={companyOf(app)} />
          <div className="min-w-0">
            {/* The link stretches over the whole row. */}
            <Link href={`/jobs/${job.id}#application`} className="leading-snug font-semibold outline-none transition-colors after:absolute after:inset-0 group-hover/row:text-primary focus-visible:underline">
              {job.title}
            </Link>
            <p className="text-[13px] text-muted-foreground">
              {companyOf(app)}
              {job.location ? ` · ${job.location}` : ""}
            </p>
            {note && <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{note}</p>}
          </div>
        </div>
      </TableCell>
      <TableCell className="whitespace-normal">
        <div className="flex flex-wrap gap-1.5">
          <StageBadge stage={stage} on={move?.day} />
          {app.pending.length > 0 && (
            <ToneBadge tone="orange">
              <Mail aria-hidden="true" />
              {app.pending.length} from Gmail
            </ToneBadge>
          )}
          {app.quiet && <ToneBadge>No reply for {QUIET_DAYS / 7}+ weeks</ToneBadge>}
        </div>
      </TableCell>
      <TableCell className="text-foreground/80">{day(job.sentAt!)}</TableCell>
      <TableCell className="text-foreground/80">{ago(app.lastAt)}</TableCell>
      <TableCell className="pr-4 text-right">
        <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover/row:translate-x-0.5" aria-hidden="true" />
      </TableCell>
    </TableRow>
  );
}

/** Check Gmail, and how the last check went; or where to connect it. */
function GmailBar() {
  const db = getDb();
  const link = getSetting(db, "gmail");
  if (!link || link.expired) {
    return (
      <p className="text-sm text-muted-foreground">
        {link ? "Google stopped taking the Gmail connection. " : "Connect Gmail to find their replies. "}
        <ListLink href="/settings?tab=gmail" className="font-medium text-primary hover:underline">
          {link ? "Reconnect it" : "Connect it"} in Settings
        </ListLink>
      </p>
    );
  }
  const last = lastEnded(db, "mail");
  const every = autoOn(db, "mail") ? getSetting(db, "gmailEveryHours") : 0;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-right text-sm text-muted-foreground">
        {last ? (
          <>
            Last checked {ago(last.finishedAt)}
            {every ? ` · by itself every ${every === 1 ? "hour" : `${every} h`}` : ""}
            <span className="block max-w-80 truncate text-xs" title={last.summary ?? last.error ?? undefined}>
              {last.summary ?? last.error}
            </span>
          </>
        ) : (
          "Not checked yet"
        )}
      </span>
      <CheckGmailButton busy={!!activeRun(db, "mail")} />
    </div>
  );
}

async function Applications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const list = applications(getDb());
  const filters: ApplicationFilters = {
    q: one(params.q).trim() || undefined,
    stage: APPLICATION_STAGES.find((s) => s === one(params.stage)),
    needs: one(params.needs) === "mail" || one(params.needs) === "quiet" ? (one(params.needs) as ApplicationFilters["needs"]) : undefined,
  };
  const sort = await askedSort(params, SORT);
  const matching = filterApplications(list, filters);
  const shown = slicePage(sorted(matching, sort, BY), await askedPage(params, { list: "applications", pageParam: "page", perParam: "per" }));
  const count = (stage: ApplicationStage) => list.filter((a) => a.stage === stage).length;
  const quiet = (stage: ApplicationStage) => list.filter((a) => a.quiet && a.stage === stage).length;
  const pending = list.flatMap((a) => a.pending.map((email) => ({ email, title: `${a.job.title} at ${companyOf(a)}` })));
  return (
    <>
      <PageHeader title="Applications" description={`${plural(list.length, "application")} you sent. You move each one along; nothing here is sent anywhere.`} actions={
          <>
            {list.length > 0 && (
              <Link href="/applications/results" className={buttonVariants({ variant: "outline" })}>
                <Scale aria-hidden="true" />
                What gets replies
              </Link>
            )}
            <GmailBar />
          </>
        }
      />
      {list.length ? (
        <>
          <div className="flex flex-wrap gap-3">
            {(Object.keys(STAGE_INFO) as ApplicationStage[]).map((stage, i) => (
              <StatTile
                key={stage}
                index={i}
                label={STAGE_INFO[stage].label}
                value={count(stage)}
                hint={quiet(stage) ? `${quiet(stage)} with no reply for ${QUIET_DAYS / 7}+ weeks` : HINTS[stage]}
                icon={STAGE_INFO[stage].icon}
                tone={STAGE_INFO[stage].tone}
                href={filters.stage === stage ? "/applications" : `/applications?stage=${stage}`}
              />
            ))}
          </div>
          {pending.length > 0 && (
            <Panel title={`From Gmail: ${plural(pending.length, "suggestion")} to look at`} description="Accept one and it becomes a step of its application; nothing moves until you do.">
              <ul className="grid gap-2.5">
                {pending.map(({ email, title }) => (
                  <Suggestion key={email.id} email={email} title={title} />
                ))}
              </ul>
            </Panel>
          )}
          <FilterBar
            path="/applications"
            q={filters.q ?? ""}
            keep={["per", "sort", "dir"]}
            selects={[
              {
                name: "stage",
                label: "Stage",
                value: filters.stage ?? "",
                emptyValue: "",
                options: [{ value: "", label: "Any stage" }, ...APPLICATION_STAGES.map((s) => ({ value: s, label: `${STAGE_INFO[s].label} (${count(s)})` }))],
              },
              {
                name: "needs",
                label: "Needs",
                value: filters.needs ?? "",
                emptyValue: "",
                options: [
                  { value: "", label: "All of them" },
                  { value: "mail", label: "A Gmail suggestion" },
                  { value: "quiet", label: `No reply for ${QUIET_DAYS / 7}+ weeks` },
                ],
              },
            ]}
          />
          {matching.length ? (
            <Panel flush className="pb-1">
              <Table className="min-w-[860px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <SortHead sort={sort} column="job" className="w-[42%] pl-4">
                      Job
                    </SortHead>
                    <SortHead sort={sort} column="stage">Stage</SortHead>
                    <SortHead sort={sort} column="sent" className="w-32">
                      Sent
                    </SortHead>
                    <SortHead sort={sort} column="updated" className="w-32">
                      Updated
                    </SortHead>
                    <TableHead className="w-10 pr-4">
                      <span className="sr-only">Open</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.rows.map((app, i) => (
                    <Row key={app.job.id} app={app} index={i} />
                  ))}
                </TableBody>
              </Table>
              <Pager info={shown.info} className="px-4 pt-3 pb-2" />
            </Panel>
          ) : (
            <EmptyNote title="No application matches these filters" icon={SearchX}>
              Clear a filter to see more.
            </EmptyNote>
          )}
        </>
      ) : (
        <EmptyNote title="Nothing sent yet" icon={Send}>
          After you send an application, press “Sent it myself” on its draft: it starts here.
        </EmptyNote>
      )}
    </>
  );
}
