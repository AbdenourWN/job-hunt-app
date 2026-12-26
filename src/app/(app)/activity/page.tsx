import { CalendarDays, Check, FileText, Gauge, ScanSearch, X } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { usedTodayUsd } from "@/claude/limits";
import { EmptyNote, PageHeader, PageLoading, Panel, StatTile, stagger, ToneBadge, type Tone } from "@/components/bits";
import { CostChart } from "@/components/cost-chart";
import { FilterBar, StopButton } from "@/components/job-actions";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { callChoices, costByDay, countCalls, countRuns, latestCalls, latestRuns, runKinds, weekSummary, type CallFilters, type RunFilters } from "@/db/activity";
import { getDb } from "@/db/client";
import type { RunStatus } from "@/db/schema";
import { getSetting } from "@/db/settings";
import { ago, clock, compact, RUN_NAMES, took, usd } from "@/lib/format";
import { clampPage, offsetOf } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import type { SortList } from "@/lib/sort";

const STATUS: Record<RunStatus, { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "orange" },
  running: { label: "Running", tone: "violet" },
  done: { label: "Done", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  stopped: { label: "Stopped", tone: "gray" },
};
const PURPOSES: Record<string, Tone> = { draft: "blue", fit: "orange", fix: "violet" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Two lists on one page: each has its own names in the address, and keeps the other's.
const RUN_SORT: SortList = { list: "runs", sortParam: "runsSort", dirParam: "runsDir", pageParams: ["runsPage"], columns: { started: "desc", run: "asc", status: "asc", took: "desc" }, fallback: "started" };
const CALL_SORT: SortList = {
  list: "calls",
  sortParam: "callsSort",
  dirParam: "callsDir",
  pageParams: ["callsPage"],
  columns: { when: "desc", for: "asc", model: "asc", fresh: "desc", cached: "desc", saved: "desc", output: "desc", time: "desc", cost: "desc" },
  fallback: "when",
};
const RUN_PARAMS = ["runsPer", "runsSort", "runsDir", "runKind", "runStatus"];
const CALL_PARAMS = ["callsPer", "callsSort", "callsDir", "callFor", "callModel", "callResult"];

export default function ActivityPage({ searchParams }: PageProps<"/activity">) {
  return (
    <Suspense fallback={<PageLoading title="Activity" />}>
      <Activity searchParams={searchParams} />
    </Suspense>
  );
}

async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const cap = getSetting(db, "dailyCapUsd");
  const today = usedTodayUsd(db);
  const week = weekSummary(db);
  // Two lists, each with its own pages and rows per page.
  const kinds = runKinds(db);
  const { purposes, models } = callChoices(db);
  const aiNames: Record<string, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity", ...Object.fromEntries(getSetting(db, "aiProviders").map((p) => [p.id, p.name])) };
  const runFilters: RunFilters = { kind: kinds.find((k) => k === one(params.runKind)), status: (Object.keys(STATUS) as RunStatus[]).find((s) => s === one(params.runStatus)) };
  const callFilters: CallFilters = { purpose: purposes.find((p) => p === one(params.callFor)), model: models.find((m) => m === one(params.callModel)), ok: one(params.callResult) === "ok" ? true : one(params.callResult) === "failed" ? false : undefined };
  const runSort = await askedSort(params, RUN_SORT);
  const callSort = await askedSort(params, CALL_SORT);
  const runsPage = clampPage(countRuns(db, runFilters), await askedPage(params, { list: "runs", pageParam: "runsPage", perParam: "runsPer" }));
  const callsPage = clampPage(countCalls(db, callFilters), await askedPage(params, { list: "calls", pageParam: "callsPage", perParam: "callsPer" }));
  const runs = latestRuns(db, runsPage.per, offsetOf(runsPage), runFilters, runSort);
  const calls = latestCalls(db, callsPage.per, offsetOf(callsPage), callFilters, callSort);

  return (
    <>
      <PageHeader
        title="Activity"
        description="What the worker did, and each AI request. Claude's cost is at API prices (your plan isn't billed per request); OpenRouter's is what it charged; Codex, Antigravity and local models report no price. The daily cap counts these prices."
      />
      <div className="flex flex-wrap gap-3">
        <StatTile
          index={0}
          label="AI today"
          value={usd(today)}
          hint={cap > 0 ? `of the ${usd(cap)} daily cap: ${Math.round((today / cap) * 100)}% used` : "no daily cap set"}
          icon={Gauge}
          tone={cap > 0 && today / cap >= 0.9 ? "red" : cap > 0 && today / cap >= 0.7 ? "orange" : "green"}
        />
        <StatTile index={1} label="Last 7 days" value={usd(week.total)} hint={`${week.requests} request${week.requests === 1 ? "" : "s"}`} icon={CalendarDays} tone="blue" />
        <StatTile index={2} label="A draft" value={week.perDraft === null ? "-" : usd(week.perDraft)} hint="on average this week" icon={FileText} tone="violet" />
        <StatTile index={3} label="A fit request" value={week.perFit === null ? "-" : usd(week.perFit)} hint="up to 15 jobs each, this week" icon={ScanSearch} tone="orange" />
      </div>

      <Panel title="AI cost per day" description="The last 14 days, by what it was for">
        <CostChart days={costByDay(db)} />
      </Panel>

      <Panel flush className="pb-1" title="Runs" description="The worker's work">
        <div className="px-4 pb-2">
          <FilterBar
            path="/activity"
            keep={[...CALL_PARAMS, "callsPage", "runsPer", "runsSort", "runsDir"]}
            selects={[
              { name: "runKind", label: "Kind of run", value: runFilters.kind ?? "", emptyValue: "", options: [{ value: "", label: "Any run" }, ...kinds.map((k) => ({ value: k, label: RUN_NAMES[k] ?? k }))] },
              { name: "runStatus", label: "Status", value: runFilters.status ?? "", emptyValue: "", options: [{ value: "", label: "Any status" }, ...(Object.keys(STATUS) as RunStatus[]).map((s) => ({ value: s, label: STATUS[s].label }))] },
            ]}
          />
        </div>
        {runs.length ? (
          <>
            <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <SortHead sort={runSort} column="run" className="w-44 pl-4">
                  Run
                </SortHead>
                <SortHead sort={runSort} column="status" className="w-28">
                  Status
                </SortHead>
                <TableHead>What happened</TableHead>
                <SortHead sort={runSort} column="started" className="w-28">
                  Started
                </SortHead>
                <SortHead sort={runSort} column="took" className="w-24">
                  Took
                </SortHead>
                <TableHead className="w-20 pr-4">
                  <span className="sr-only">Stop</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run, i) => {
                const busy = run.status === "queued" || run.status === "running";
                return (
                  <TableRow key={run.id} className="animate-rise" style={stagger(i)}>
                    <TableCell className="pl-4">
                      <span className="font-medium">{RUN_NAMES[run.kind] ?? run.kind}</span> <span className="text-xs text-muted-foreground">#{run.id}</span>
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={STATUS[run.status].tone}>{STATUS[run.status].label}</ToneBadge>
                    </TableCell>
                    <TableCell className="text-sm whitespace-normal text-foreground/85">
                      {run.status === "failed" ? <span className="text-(--tone-red-fg)">{run.error}</span> : busy ? (run.progress?.label ?? "Waiting for the worker") : run.summary}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{ago(run.startedAt ?? run.queuedAt)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular-nums">
                      {run.startedAt && run.finishedAt ? took(Date.parse(run.finishedAt) - Date.parse(run.startedAt)) : "-"}
                    </TableCell>
                    <TableCell className="pr-4 text-right">{busy && <StopButton id={run.id} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            </Table>
            <Pager info={runsPage} className="px-4 pt-3 pb-2" />
          </>
        ) : (
          <div className="px-4 pb-3">
            <EmptyNote title={runFilters.kind || runFilters.status ? "No run matches these filters" : "No runs yet"}>{runFilters.kind || runFilters.status ? "Clear a filter to see more." : "Collect from the Inbox to start."}</EmptyNote>
          </div>
        )}
      </Panel>

      <Panel flush className="pb-1" title="AI requests" description="Each one: the AI and model, fresh input, input read from the cache, input saved to it, and output">
        <div className="px-4 pb-2">
          <FilterBar
            path="/activity"
            keep={[...RUN_PARAMS, "runsPage", "callsPer", "callsSort", "callsDir"]}
            selects={[
              { name: "callFor", label: "What for", value: callFilters.purpose ?? "", emptyValue: "", options: [{ value: "", label: "Any purpose" }, ...purposes.map((p) => ({ value: p, label: p }))] },
              { name: "callModel", label: "Model", value: callFilters.model ?? "", emptyValue: "", options: [{ value: "", label: "Any model" }, ...models.map((m) => ({ value: m, label: m }))] },
              {
                name: "callResult",
                label: "Result",
                value: callFilters.ok === undefined ? "" : callFilters.ok ? "ok" : "failed",
                emptyValue: "",
                options: [
                  { value: "", label: "Worked or failed" },
                  { value: "ok", label: "Worked" },
                  { value: "failed", label: "Failed" },
                ],
              },
            ]}
          />
        </div>
        {calls.length ? (
          <>
            <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <SortHead sort={callSort} column="when" className="w-36 pl-4">
                  When
                </SortHead>
                <SortHead sort={callSort} column="for" className="w-24">
                  For
                </SortHead>
                <SortHead sort={callSort} column="model">Model</SortHead>
                <SortHead sort={callSort} column="fresh" align="right">
                  Fresh
                </SortHead>
                <SortHead sort={callSort} column="cached" align="right">
                  Cached
                </SortHead>
                <SortHead sort={callSort} column="saved" align="right">
                  Saved
                </SortHead>
                <SortHead sort={callSort} column="output" align="right">
                  Output
                </SortHead>
                <SortHead sort={callSort} column="time" align="right">
                  Time
                </SortHead>
                <SortHead sort={callSort} column="cost" align="right">
                  Cost
                </SortHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Worked</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {calls.map((c, i) => (
                <TableRow key={c.id} className="animate-rise" style={stagger(i)}>
                  <TableCell className="pl-4 text-sm">
                    {ago(c.startedAt)} <span className="text-xs text-muted-foreground">{clock(c.startedAt)}</span>
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={PURPOSES[c.purpose] ?? "gray"}>{c.purpose}</ToneBadge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground/85">{aiNames[c.provider] ?? c.provider}</span> · {c.model}
                  </TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{compact(c.inputTokens)}</TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground tabular-nums">{compact(c.cacheReadTokens)}</TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground tabular-nums">{compact(c.cacheWriteTokens)}</TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{compact(c.outputTokens)}</TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground tabular-nums">{took(c.durationMs)}</TableCell>
                  <TableCell className="text-right text-sm font-semibold tabular-nums">{usd(c.costUsd)}</TableCell>
                  <TableCell className="pr-4" title={c.error ?? "Worked"}>
                    {c.ok ? <Check className="size-4 text-(--tone-green-fg)" aria-label="Worked" /> : <X className="size-4 text-(--tone-red-fg)" aria-label={`Failed: ${c.error ?? ""}`} />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            </Table>
            <Pager info={callsPage} className="px-4 pt-3 pb-2" />
          </>
        ) : (
          <div className="px-4 pb-3">
            <EmptyNote title="No AI request yet" />
          </div>
        )}
      </Panel>
    </>
  );
}
