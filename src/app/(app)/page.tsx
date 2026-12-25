import { Archive, FileText, Gauge, Hourglass, SearchX, Sparkles, type LucideIcon } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyNote, PageHeader, PageLoading, Panel, StatTile, TONES, type Tone } from "@/components/bits";
import { DraftPicker, PickBar, type DraftEstimate } from "@/components/draft-picker";
import { CollectButton, FilterBar, FitButton, RefitAllButton, type RefitEstimate } from "@/components/job-actions";
import { JobTable } from "@/components/job-table";
import { Pager } from "@/components/pager";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/url-tabs";
import { usedTodayUsd } from "@/claude/limits";
import { draftAverage, draftCostLabel, fitCostLabel, fitEstimate } from "@/db/activity";
import { getDb } from "@/db/client";
import { inboxJobs, jobCounts, type InboxFilters, type JobRow } from "@/db/inbox";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { sorted, type SortList } from "@/lib/sort";
import { cn } from "@/lib/utils";
import { stageCounts } from "@/db/jobs";
import { activeRun, lastEnded, latestRun } from "@/db/runs";
import type { WorkMode } from "@/db/schema";
import { autoOn, getSetting } from "@/db/settings";
import { ago, plural } from "@/lib/format";
import { countryName } from "@/lib/places";

const MODES: { value: WorkMode; label: string }[] = [
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
];
const SCORES = [80, 70, 60, 50];
const TABS = ["best", "below", "waiting"] as const;
type Tab = (typeof TABS)[number];
const SOURCES: Record<string, string> = { freehire: "freehire", linkedin: "LinkedIn", web: "Links you pasted" };
// The three groups share one sort: newest found first.
const SORT: SortList = { list: "inbox", sortParam: "sort", dirParam: "dir", pageParams: ["bestPage", "belowPage", "waitingPage"], columns: { found: "desc", score: "desc", job: "asc", place: "asc", posted: "desc", source: "asc" }, fallback: "found" };
const BY = {
  found: (j: JobRow) => j.firstSeenAt,
  score: (j: JobRow) => j.fit?.score,
  job: (j: JobRow) => j.title,
  place: (j: JobRow) => j.location,
  posted: (j: JobRow) => j.postedAt,
  source: (j: JobRow) => SOURCES[j.source] ?? j.source,
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The filters in the address, keeping only values that make sense. */
function readFilters(params: Params, countries: string[], sources: string[]): InboxFilters {
  const mode = one(params.mode) as WorkMode;
  const min = Number(one(params.min));
  return {
    q: one(params.q).trim() || undefined,
    country: countries.includes(one(params.country)) ? one(params.country) : undefined,
    mode: MODES.some((m) => m.value === mode) ? mode : undefined,
    min: SCORES.includes(min) ? min : undefined,
    source: sources.includes(one(params.source)) ? one(params.source) : undefined,
    fresh: one(params.found) === "last" || undefined,
  };
}

export default function InboxPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageLoading title="Inbox" />}>
      <Inbox searchParams={searchParams} />
    </Suspense>
  );
}

async function Inbox({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const minScore = getSetting(db, "draftMinScore");
  const counts = jobCounts(db, minScore);
  // The country list comes from the jobs themselves, so read them once unfiltered for it; and the picks keep
  // the jobs still in the Inbox, whatever the filters show.
  const everything = inboxJobs(db, {}, minScore);
  const { countries, sources } = everything;
  const known = [...everything.best, ...everything.below, ...everything.waiting].map((j) => j.id);
  const average = draftAverage(db);
  const cap = getSetting(db, "dailyCapUsd");
  const estimate: DraftEstimate = { usd: average?.usd ?? 0.05, secs: average?.secs ?? 60, capLeft: cap > 0 ? Math.max(0, cap - usedTodayUsd(db)) : null };
  const draftCost = draftCostLabel(db);
  const filters = readFilters(params, countries, sources);
  const inbox = inboxJobs(db, filters, minScore);
  const filtered = Object.values(filters).some((v) => v !== undefined);
  const shown = inbox.best.length + inbox.below.length + inbox.waiting.length;

  const latest = latestRun(db, "collect");
  const collecting = latest?.status === "queued" || latest?.status === "running";
  const last = lastEnded(db, "collect");
  const collectEvery = autoOn(db, "collect") ? getSetting(db, "collectEveryHours") : 0;
  // Passed the free checks (or restored by you) and waiting for a score; and what scoring every job again takes.
  const stages = stageCounts(db);
  const unscored = stages.checked ?? 0;
  const refitCount = unscored + (stages.scored ?? 0);
  const refit: RefitEstimate = { count: refitCount, ...fitEstimate(db, refitCount), capLeft: estimate.capLeft };
  const fitting = !!activeRun(db, "fit");

  // The three groups are tabs, each with its own pages; they share one rows-per-page.
  const tab = TABS.find((t) => t === one(params.tab)) ?? "best";
  const sort = await askedSort(params, SORT);
  const lists: Record<Tab, JobRow[]> = { best: sorted(inbox.best, sort, BY), below: sorted(inbox.below, sort, BY), waiting: sorted(inbox.waiting, sort, BY) };
  const paged = Object.fromEntries(
    await Promise.all(TABS.map(async (t) => [t, slicePage(lists[t], await askedPage(params, { list: "inbox", pageParam: `${t}Page`, perParam: "per" }))] as const)),
  ) as Record<Tab, ReturnType<typeof slicePage<JobRow>>>;
  const groups: Record<Tab, { label: string; tone: Tone; description: string; empty: string; emptyHint: string; icon: LucideIcon }> = {
    best: {
      label: `Score ${minScore} or more`,
      tone: "green",
      description: autoOn(db, "draft")
        ? `The best ${minScore}+ jobs are drafted by themselves after each fit check, up to ${getSetting(db, "draftsPerDay")} a day. Draft any other from its menu.`
        : "Tick the jobs you want and press Draft jobs, or draft one from its menu.",
      empty: `No job scores ${minScore} or more right now`,
      emptyHint: "Collect, and the best new ones land here after their fit check.",
      icon: Sparkles,
    },
    below: {
      label: `Below ${minScore}`,
      tone: "blue",
      description: `Scored under ${minScore}: drafted only when you ask, from a row's menu.`,
      empty: `No job scored under ${minScore}`,
      emptyHint: "Jobs the fit check scores lower land here.",
      icon: Gauge,
    },
    waiting: {
      label: "Not scored yet",
      tone: "violet",
      description: "Waiting for the free checks or the fit check; each moves to a tab above once it has its score.",
      empty: "Nothing waiting",
      emptyHint: "Every job has its score.",
      icon: Hourglass,
    },
  };

  return (
    <>
      <PageHeader
        title="Inbox"
        description={
          <>
            {plural(counts.best, "job")} scored {minScore} or more{last?.finishedAt ? ` · last collect ${ago(last.finishedAt)}` : " · nothing collected yet"}
            {collectEvery ? ` · by itself every ${collectEvery === 1 ? "hour" : `${collectEvery} h`}` : ""}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <RefitAllButton estimate={refit} busy={fitting} />
            <FitButton count={unscored} cost={fitCostLabel(db, unscored)} busy={fitting} />
            <CollectButton busy={collecting} />
          </div>
        }
      />

      <div className="flex flex-wrap gap-3">
        <StatTile index={0} label="Best fits" value={counts.best} hint={`scored ${minScore} or more, not drafted yet`} icon={Sparkles} tone="green" href="/?tab=best" />
        <StatTile index={1} label="Ready to review" value={counts.drafted} hint="drafted, waiting for you" icon={FileText} tone="violet" href="/review" />
        <StatTile index={2} label="In the checks" value={counts.waiting} hint="waiting for the free checks or the fit check" icon={Hourglass} tone="orange" />
        <StatTile index={3} label="Dropped" value={counts.dropped} hint="each with its reason; restore any" icon={Archive} tone="gray" href="/dropped" />
      </div>

      <FilterBar
        path="/"
        q={filters.q ?? ""}
        keep={["tab", "per", "sort", "dir"]}
        selects={[
          {
            name: "country",
            label: "Country",
            value: filters.country ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Any country" }, ...countries.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label))],
          },
          { name: "mode", label: "Work mode", value: filters.mode ?? "", emptyValue: "", options: [{ value: "", label: "Any work mode" }, ...MODES] },
          {
            name: "min",
            label: "Lowest score",
            value: filters.min ? String(filters.min) : "",
            emptyValue: "",
            options: [{ value: "", label: "Any score" }, ...SCORES.map((s) => ({ value: String(s), label: `Score ${s}+` }))],
          },
          { name: "source", label: "Source", value: filters.source ?? "", emptyValue: "", options: [{ value: "", label: "Any source" }, ...sources.map((s) => ({ value: s, label: SOURCES[s] ?? s }))] },
          {
            name: "found",
            label: "Found",
            value: filters.fresh ? "last" : "",
            emptyValue: "",
            options: [
              { value: "", label: "Found any time" },
              { value: "last", label: "In the last collect" },
            ],
          },
        ]}
      />

      <DraftPicker known={known} estimate={estimate}>
      {filtered && !shown ? (
        <EmptyNote title="No job matches these filters" icon={SearchX}>
          Clear a filter to see more.
        </EmptyNote>
      ) : (
        <UrlTabs key={tab} value={tab} className="animate-rise gap-4">
          <TabsList className="flex-wrap p-1 group-data-horizontal/tabs:h-auto">
            {TABS.map((t) => (
              <TabsTrigger key={t} value={t} className="h-9 gap-2 px-3.5">
                {groups[t].label}
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", TONES[groups[t].tone])}>{paged[t].info.total}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          {TABS.map((t) => (
            <TabsContent key={t} value={t} className="grid gap-3">
              {paged[t].rows.length > 0 && <PickBar pageIds={paged[t].rows.map((j) => j.id)} tabIds={lists[t].map((j) => j.id)} cost={draftCost} />}
              <Panel flush description={groups[t].description} className="pb-1">
                {paged[t].rows.length ? (
                  <>
                    <JobTable rows={paged[t].rows} draftCost={draftCost} sort={sort} pick />
                    <Pager info={paged[t].info} className="px-4 pt-3 pb-2" />
                  </>
                ) : (
                  <div className="px-4 pb-3">
                    <EmptyNote title={groups[t].empty} icon={groups[t].icon}>
                      {filtered ? "None that matches these filters." : groups[t].emptyHint}
                    </EmptyNote>
                  </div>
                )}
              </Panel>
            </TabsContent>
          ))}
        </UrlTabs>
      )}
      </DraftPicker>
    </>
  );
}
