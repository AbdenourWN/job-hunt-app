import { Archive, Copy, Filter, SearchX, Sparkles, User } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompanyAvatar, EmptyNote, PageHeader, PageLoading, Panel, ScoreRing, StatTile, stagger, ToneBadge, type Tone } from "@/components/bits";
import { DeleteAllDropped, DroppedPickBar, DroppedPickBox, DroppedPicker } from "@/components/dropped-picker";
import { FilterBar, RestoreButton } from "@/components/job-actions";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/db/client";
import { droppedJobs, type DroppedFilters, type DroppedJob } from "@/db/dropped";
import { DROPPED_BY, type DroppedBy } from "@/db/schema";
import { ago, plural } from "@/lib/format";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { countryName } from "@/lib/places";
import { sorted, type SortList } from "@/lib/sort";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const WHO: Record<DroppedBy, { label: string; tone: Tone }> = {
  check: { label: "Free checks", tone: "orange" },
  fit: { label: "Fit check", tone: "violet" },
  you: { label: "You", tone: "blue" },
  duplicate: { label: "Duplicate", tone: "gray" },
};

const SORT: SortList = { list: "dropped", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { found: "desc", score: "desc", job: "asc", why: "asc", who: "asc" }, fallback: "found" };
const BY = {
  found: (j: DroppedJob) => j.foundAt,
  score: (j: DroppedJob) => j.score,
  job: (j: DroppedJob) => j.title,
  why: (j: DroppedJob) => j.reason,
  who: (j: DroppedJob) => (j.droppedBy ? WHO[j.droppedBy].label : null),
};

export default function DroppedPage({ searchParams }: PageProps<"/dropped">) {
  return (
    <Suspense fallback={<PageLoading title="Dropped" />}>
      <Dropped searchParams={searchParams} />
    </Suspense>
  );
}

async function Dropped({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  await connection();
  const by = DROPPED_BY.find((b) => b === one(params.by));
  const filters: DroppedFilters = { by, why: one(params.why) || undefined, q: one(params.q).trim() || undefined, country: one(params.country) || undefined };
  const { rows, ids, by: counts, groups, countries } = droppedJobs(getDb(), filters);
  const filtered = !!(filters.by || filters.why || filters.q || filters.country);
  const sort = await askedSort(params, SORT);
  const shown = slicePage(sorted(rows, sort, BY), await askedPage(params, { list: "dropped", pageParam: "page", perParam: "per" }));
  // The address a tile links to: its dropper, keeping the search.
  const byHref = (b: DroppedBy) => `/dropped?${new URLSearchParams({ ...(filters.by === b ? {} : { by: b }), ...(filters.q ? { q: filters.q } : {}) })}`;

  return (
    <DroppedPicker known={ids}>
      <PageHeader
        title="Dropped"
        description={`${plural(ids.length, "job")} kept out of your Inbox, each with why and the words that did it. Restore brings one back; after that, nothing automatic drops it again.`}
        actions={<DeleteAllDropped />}
      />
      <div className="flex flex-wrap gap-3">
        <StatTile index={0} label="By the free checks" value={counts.check ?? 0} hint="language, place, visa, seniority…" icon={Filter} tone="orange" href={byHref("check")} />
        <StatTile index={1} label="By the fit check" value={counts.fit ?? 0} hint="a deal-breaker Claude found" icon={Sparkles} tone="violet" href={byHref("fit")} />
        <StatTile index={2} label="By you" value={counts.you ?? 0} hint="with your reason" icon={User} tone="blue" href={byHref("you")} />
        <StatTile index={3} label="Duplicates" value={counts.duplicate ?? 0} hint="the same job under another title" icon={Copy} tone="gray" href={byHref("duplicate")} />
      </div>
      <FilterBar
        path="/dropped"
        q={filters.q ?? ""}
        keep={["per", "sort", "dir"]}
        selects={[
          {
            name: "by",
            label: "Who dropped it",
            value: filters.by ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Anyone" }, ...DROPPED_BY.map((b) => ({ value: b, label: WHO[b].label }))],
          },
          {
            name: "country",
            label: "Country",
            value: filters.country ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Any country" }, ...countries.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label))],
          },
          {
            name: "why",
            label: "Why",
            value: filters.why ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Any reason" }, ...groups.map((g) => ({ value: g.why, label: `${g.label} (${g.n})` }))],
          },
        ]}
      />
      {rows.length > 0 && <DroppedPickBar pageIds={shown.rows.map((j) => j.id)} shownIds={rows.map((j) => j.id)} />}
      {rows.length ? (
        <Panel flush className="pb-1" title={filtered ? `${plural(rows.length, "job")} match` : undefined}>
          <Table className="min-w-[1060px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 pl-4">
                  <span className="sr-only">Pick</span>
                </TableHead>
                <SortHead sort={sort} column="score" className="w-20">
                  Score
                </SortHead>
                <SortHead sort={sort} column="job" className="w-[30%]">
                  Job
                </SortHead>
                <SortHead sort={sort} column="why">Why</SortHead>
                <SortHead sort={sort} column="who" className="w-28">
                  Who
                </SortHead>
                <SortHead sort={sort} column="found" className="w-28">
                  Found
                </SortHead>
                <TableHead className="w-28 pr-4 text-right">
                  <span className="sr-only">Restore</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.rows.map((job, i) => (
                <TableRow key={job.id} className="group/row animate-rise" style={stagger(i)}>
                  <TableCell className="py-3 pl-4">
                    <DroppedPickBox id={job.id} label={`${job.title} at ${job.company}`} />
                  </TableCell>
                  <TableCell>{job.score !== null ? <ScoreRing score={job.score} size={36} /> : <span className="text-muted-foreground">-</span>}</TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex items-center gap-3">
                      <CompanyAvatar company={job.company} />
                      <div className="min-w-0">
                        <Link href={`/jobs/${job.id}`} className="leading-snug font-semibold transition-colors group-hover/row:text-primary">
                          {job.title}
                        </Link>
                        <div className="text-[13px] text-muted-foreground">
                          {job.company}
                          {job.location ? ` · ${job.location}` : ""}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <p className="text-sm font-medium">{job.reason}</p>
                    {job.evidence && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">“{job.evidence}”</p>}
                    {job.sameAs && (
                      <Link href={`/jobs/${job.sameAs}`} className="text-[13px] text-primary hover:underline">
                        Open the job it duplicates
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>{job.droppedBy ? <ToneBadge tone={WHO[job.droppedBy].tone}>{WHO[job.droppedBy].label}</ToneBadge> : <ToneBadge>Unknown</ToneBadge>}</TableCell>
                  <TableCell className="text-foreground/80">{ago(job.foundAt)}</TableCell>
                  <TableCell className="pr-4 text-right">
                    <RestoreButton id={job.id} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pager info={shown.info} className="px-4 pt-3 pb-2" />
        </Panel>
      ) : filtered ? (
        <EmptyNote title="No dropped job matches these filters" icon={SearchX}>
          Clear a filter to see more.
        </EmptyNote>
      ) : (
        <EmptyNote title="Nothing dropped" icon={Archive}>
          Jobs the checks or you drop land here, each with why.
        </EmptyNote>
      )}
    </DroppedPicker>
  );
}
