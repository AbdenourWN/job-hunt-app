import Link from "next/link";
import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { JobRow } from "@/db/inbox";
import { ago } from "@/lib/format";
import { countryName } from "@/lib/places";
import type { SortInfo } from "@/lib/sort";
import { CompanyAvatar, ScoreRing, scoreTone, stagger, ToneBadge } from "./bits";
import { JobPickBox } from "./draft-picker";
import { JobRowMenu } from "./job-actions";
import { SortHead } from "./sort-head";

const SOURCES: Record<string, string> = { freehire: "freehire", linkedin: "LinkedIn" };
const MODES = { remote: { label: "Remote", tone: "green" }, hybrid: { label: "Hybrid", tone: "blue" }, onsite: { label: "On-site", tone: "gray" } } as const;

/** What the free checks flagged and what the fit check found missing, as badges; their evidence shows on hover. */
function Notes({ job }: { job: JobRow }) {
  const flags = job.checks.filter((c) => c.effect === "flag");
  const gaps = job.fit?.gaps ?? [];
  const badges: ReactNode[] = flags.slice(0, 2).map((f) => (
    <ToneBadge key={f.rule} tone="orange" title={f.evidence ?? undefined}>
      {f.label}
    </ToneBadge>
  ));
  if (flags.length > 2) badges.push(<ToneBadge key="more">+{flags.length - 2}</ToneBadge>);
  if (gaps.length) {
    badges.push(
      <ToneBadge key="gaps" title={gaps.join("\n")}>
        {gaps.length} {gaps.length === 1 ? "gap" : "gaps"}
      </ToneBadge>,
    );
  }
  // The freshness check found it may be closed (under DROP_UNDER it would have been dropped).
  const odds = job.freshness?.odds;
  if (odds !== undefined && odds < 50) {
    badges.push(
      <ToneBadge key="open" tone="red" title={job.freshness!.signals.join("\n")}>
        Maybe closed · {odds}%
      </ToneBadge>,
    );
  }
  if (!job.fit) badges.push(<ToneBadge key="stage" tone="violet">{job.stage === "new" ? "Free checks next" : "Fit check next"}</ToneBadge>);
  return <div className="flex flex-wrap gap-1.5">{badges}</div>;
}

/**
 * A list of jobs: the Inbox's groups, sorted from their headers. Each row opens its job page; its menu drafts or
 * drops it. With `pick`, each row has a box to draft many at once (inside a DraftPicker).
 */
export function JobTable({ rows, draftCost, sort, pick = false }: { rows: JobRow[]; draftCost: string; sort: SortInfo; pick?: boolean }) {
  const now = new Date();
  return (
    <Table className="min-w-[1000px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {pick && (
            <TableHead className="w-10 pl-4">
              <span className="sr-only">Pick</span>
            </TableHead>
          )}
          <SortHead sort={sort} column="score" className={pick ? "w-20" : "w-20 pl-4"}>
            Score
          </SortHead>
          <SortHead sort={sort} column="job" className="w-[32%]">
            Job
          </SortHead>
          <SortHead sort={sort} column="place">Place</SortHead>
          <SortHead sort={sort} column="found">Found</SortHead>
          <SortHead sort={sort} column="posted">Posted</SortHead>
          <SortHead sort={sort} column="source">Source</SortHead>
          <TableHead>Notes</TableHead>
          <TableHead className="w-12 pr-4">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((job, i) => {
          const mode = job.workMode ? MODES[job.workMode] : null;
          return (
            <TableRow key={job.id} className="group/row animate-rise" style={stagger(i)}>
              {pick && (
                <TableCell className="pl-4">
                  <JobPickBox id={job.id} label={`${job.title} at ${job.company}`} />
                </TableCell>
              )}
              <TableCell className={pick ? "relative py-2.5" : "relative py-2.5 pl-4"}>
                <span
                  aria-hidden="true"
                  className="absolute inset-y-1.5 left-0 w-[3px] rounded-full opacity-0 transition-opacity group-hover/row:opacity-100"
                  style={{ background: job.fit ? `var(--tone-${scoreTone(job.fit.score)}-fg)` : "var(--brand-2)" }}
                />
                {job.fit ? (
                  <ScoreRing score={job.fit.score} />
                ) : (
                  <span className="grid size-10 place-items-center rounded-full border-2 border-dashed border-(--tone-gray-bg) text-xs text-muted-foreground" title="Not scored yet">
                    -
                  </span>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex items-center gap-3">
                  <CompanyAvatar company={job.company} />
                  <div className="min-w-0">
                    <Link
                      href={`/jobs/${job.id}`}
                      className="font-semibold leading-snug text-foreground outline-none transition-colors group-hover/row:text-primary focus-visible:underline"
                    >
                      {job.title}
                    </Link>
                    <div className="mt-0.5 text-[13px] text-muted-foreground">{job.company}</div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col items-start gap-1">
                  <span className="text-foreground/85">{job.location ?? (job.countries.map(countryName).join(", ") || "-")}</span>
                  {mode && <ToneBadge tone={mode.tone} className="h-5 text-[11px]">{mode.label}</ToneBadge>}
                </div>
              </TableCell>
              <TableCell className="text-foreground/80">{ago(job.firstSeenAt, now)}</TableCell>
              <TableCell className="text-foreground/80">{ago(job.postedAt, now)}</TableCell>
              <TableCell className="text-foreground/80">{SOURCES[job.source] ?? job.source}</TableCell>
              <TableCell className="whitespace-normal">
                <Notes job={job} />
              </TableCell>
              <TableCell className="pr-4 text-right">
                <JobRowMenu job={{ id: job.id, title: job.title, company: job.company, url: job.url }} draftCost={draftCost} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
