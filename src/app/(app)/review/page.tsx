import { FileText, SearchX, Send } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { OpenJobButton } from "@/components/apply-buttons";
import { CompanyAvatar, EmptyNote, PageHeader, PageLoading, Panel, ScoreRing, stagger, ToneBadge, type Tone } from "@/components/bits";
import { FillPicker, PickBox } from "@/components/fill-picker";
import { FilterBar } from "@/components/job-actions";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/url-tabs";
import { getDb } from "@/db/client";
import { filterReview, reviewItems, type FormState, type ReviewFilters, type ReviewItem } from "@/db/drafts";
import { latestFills, type Fill } from "@/db/fills";
import { activeFills, type Run } from "@/db/runs";
import type { DraftFlag } from "@/db/schema";
import { ago, plural } from "@/lib/format";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { countryName } from "@/lib/places";
import { sorted, type SortInfo, type SortList } from "@/lib/sort";
import { isLinkedIn } from "@/lib/text";

export default function ReviewPage({ searchParams }: PageProps<"/review">) {
  return (
    <Suspense fallback={<PageLoading title="Review" />}>
      <Review searchParams={searchParams} />
    </Suspense>
  );
}

const FLAG_TONES: Partial<Record<DraftFlag["check"], Tone>> = { facts: "red", pdf: "red", writing: "orange", length: "orange", pages: "orange", ats: "blue" };

/** A draft's flags as one badge per kind: "2 facts", "1 writing". */
function FlagBadges({ flags }: { flags: DraftFlag[] }) {
  if (!flags.length) return <ToneBadge tone="green">No flags</ToneBadge>;
  const counts = new Map<DraftFlag["check"], number>();
  for (const f of flags) counts.set(f.check, (counts.get(f.check) ?? 0) + 1);
  return (
    <div className="flex flex-wrap gap-1.5">
      {[...counts].map(([check, n]) => (
        <ToneBadge key={check} tone={FLAG_TONES[check] ?? "gray"}>
          {n} {check === "ats" ? "ATS" : check}
        </ToneBadge>
      ))}
    </div>
  );
}

/** Where a draft's form stands: being filled, filled (and how much is left to you), or waiting for you on LinkedIn. */
function FillState({ linkedIn, fill, active }: { linkedIn: boolean; fill: Fill | undefined; active: Run | undefined }) {
  if (active) {
    return (
      <ToneBadge tone="blue" className={active.status === "running" ? "animate-pulse" : ""}>
        {active.status === "running" ? "Filling the form…" : "Waiting to fill"}
      </ToneBadge>
    );
  }
  if (linkedIn && !fill?.fields.length) return <ToneBadge title="Open the posting, press Apply there, then press Fill the page I'm on from the draft">Apply on LinkedIn first</ToneBadge>;
  if (!fill) return <span className="text-muted-foreground">-</span>;
  if (!fill.fields.length) return <ToneBadge tone="orange" title={fill.note ?? undefined}>No form on the page</ToneBadge>;
  if (fill.fields.every((f) => f.note === "Sign in yourself")) return <ToneBadge tone="orange">Sign in first</ToneBadge>;
  const left = fill.fields.filter((f) => f.colour === "red").length;
  return (
    <ToneBadge tone={left ? "orange" : "green"} title={`Filled ${ago(fill.createdAt)}`}>
      Form {fill.fields.length - left}/{fill.fields.length} filled{left ? ` · ${left} for you` : ""}
    </ToneBadge>
  );
}

/** The drafts as a table, sorted from its headers. `pick` is the To review tab: boxes to fill several, and how each form stands. */
function DraftTable({ items, sort, fills, filling, pick = false }: { items: ReviewItem[]; sort: SortInfo; fills?: Map<number, Fill>; filling?: Map<number, Run>; pick?: boolean }) {
  return (
    <Table className="min-w-[940px]">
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
          <SortHead sort={sort} column="place">
            Place
          </SortHead>
          <TableHead>Flags</TableHead>
          {pick && <TableHead>Form</TableHead>}
          <SortHead sort={sort} column="created" className="w-28">
            {pick ? "Drafted" : "Sent"}
          </SortHead>
          <TableHead className="w-14 pr-4">
            <span className="sr-only">Open in the apply browser</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map(({ job, draft }, i) => {
          const linkedIn = isLinkedIn(job.url);
          const active = filling?.get(draft.id);
          return (
            <TableRow key={draft.id} className="group/row animate-rise" style={stagger(i)}>
              {pick && (
                <TableCell className="pl-4">
                  <PickBox draftId={draft.id} label={`${job.title} at ${draft.letter.company}`} disabled={linkedIn || !!active} />
                </TableCell>
              )}
              <TableCell className={pick ? "py-2.5" : "py-2.5 pl-4"}>{job.fit ? <ScoreRing score={job.fit.score} /> : <span className="text-muted-foreground">-</span>}</TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex items-center gap-3">
                  <CompanyAvatar company={draft.letter.company} />
                  <div className="min-w-0">
                    <Link href={`/review/${draft.id}`} className="leading-snug font-semibold outline-none transition-colors group-hover/row:text-primary focus-visible:underline">
                      {job.title}
                    </Link>
                    <div className="mt-0.5 text-[13px] text-muted-foreground">{draft.letter.company}</div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="whitespace-normal text-foreground/85">{job.location ?? (job.countries.map(countryName).join(", ") || "-")}</TableCell>
              <TableCell className="whitespace-normal">
                <FlagBadges flags={draft.flags} />
              </TableCell>
              {pick && (
                <TableCell className="whitespace-normal">
                  <FillState linkedIn={linkedIn} fill={fills?.get(job.id)} active={active} />
                </TableCell>
              )}
              <TableCell className="text-foreground/80">{ago(job.sentAt ?? draft.createdAt)}</TableCell>
              <TableCell className="pr-4 text-right">
                <OpenJobButton jobId={job.id} variant="icon" />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const TABS = ["review", "sent"] as const;
const COLUMNS: SortList["columns"] = { created: "desc", score: "desc", job: "asc", place: "asc" };
const REVIEW_SORT: SortList = { list: "review", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: COLUMNS, fallback: "created" };
const SENT_SORT: SortList = { list: "sent", sortParam: "sentSort", dirParam: "sentDir", pageParams: ["sentPage"], columns: COLUMNS, fallback: "created" };
const BY = {
  created: (i: ReviewItem) => i.job.sentAt ?? i.draft.createdAt,
  score: (i: ReviewItem) => i.job.fit?.score,
  job: (i: ReviewItem) => i.job.title,
  place: (i: ReviewItem) => i.job.location,
};
const FORMS: { value: FormState; label: string }[] = [
  { value: "none", label: "Not filled yet" },
  { value: "left", label: "Something left for you" },
  { value: "filled", label: "All filled" },
  { value: "linkedin", label: "LinkedIn: apply there first" },
];

async function Review({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const all = reviewItems(db);
  const items = [...all.toReview, ...all.sent];
  const countries = [...new Set(items.flatMap((i) => i.job.countries))];
  const fills = latestFills(db, all.toReview.map((i) => i.job.id));
  const filling = activeFills(db);
  const filters: ReviewFilters = {
    q: one(params.q).trim() || undefined,
    country: countries.includes(one(params.country)) ? one(params.country) : undefined,
    flags: one(params.flags) === "some" || one(params.flags) === "none" ? (one(params.flags) as ReviewFilters["flags"]) : undefined,
    form: FORMS.find((f) => f.value === one(params.form))?.value,
  };
  const filtered = !!(filters.q || filters.country || filters.flags || filters.form);
  const reviewSort = await askedSort(params, REVIEW_SORT);
  const sentSort = await askedSort(params, SENT_SORT);
  const toReview = sorted(filterReview(all.toReview, filters, fills), reviewSort, BY);
  const sent = sorted(filterReview(all.sent, filters, fills), sentSort, BY);
  const tab = TABS.find((t) => t === params.tab) ?? "review";
  // The two tabs share one rows-per-page; each has its own pages and its own sort.
  const review = slicePage(toReview, await askedPage(params, { list: "review", pageParam: "page", perParam: "per" }));
  const sentPage = slicePage(sent, await askedPage(params, { list: "review", pageParam: "sentPage", perParam: "per" }));
  // Select all picks the drafts on the page you see.
  const fillable = review.rows.filter((i) => !isLinkedIn(i.job.url) && !filling.has(i.draft.id)).map((i) => i.draft.id);
  return (
    <>
      <PageHeader title="Review" description={`${plural(all.toReview.length, "draft")} to read and send. Nothing is sent without you.`} />
      <FilterBar
        path="/review"
        q={filters.q ?? ""}
        keep={["tab", "per", "sort", "dir", "sentSort", "sentDir"]}
        selects={[
          {
            name: "country",
            label: "Country",
            value: filters.country ?? "",
            emptyValue: "",
            options: [{ value: "", label: "Any country" }, ...countries.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label))],
          },
          {
            name: "flags",
            label: "Flags",
            value: filters.flags ?? "",
            emptyValue: "",
            options: [
              { value: "", label: "With or without flags" },
              { value: "some", label: "With flags" },
              { value: "none", label: "No flags" },
            ],
          },
          { name: "form", label: "Form", value: filters.form ?? "", emptyValue: "", options: [{ value: "", label: "Any form" }, ...FORMS] },
        ]}
      />
      <UrlTabs key={tab} value={tab} className="animate-rise gap-4">
        <TabsList className="p-1 group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="review" className="h-9 px-3.5">
            <FileText aria-hidden="true" />
            To review <span className="text-muted-foreground tabular-nums">{toReview.length}</span>
          </TabsTrigger>
          <TabsTrigger value="sent" className="h-9 px-3.5">
            <Send aria-hidden="true" />
            Sent <span className="text-muted-foreground tabular-nums">{sent.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="review">
          {toReview.length ? (
            <FillPicker fillable={fillable}>
              <Panel flush className="pb-1">
                <DraftTable items={review.rows} sort={reviewSort} fills={fills} filling={filling} pick />
                <Pager info={review.info} className="px-4 pt-3 pb-2" />
              </Panel>
            </FillPicker>
          ) : filtered ? (
            <EmptyNote title="No draft matches these filters" icon={SearchX}>
              Clear a filter to see more.
            </EmptyNote>
          ) : (
            <EmptyNote title="Nothing to review" icon={FileText}>
              The best jobs are drafted after each fit check; draft any other from its menu.
            </EmptyNote>
          )}
        </TabsContent>
        <TabsContent value="sent">
          {sent.length ? (
            <Panel flush className="pb-1">
              <DraftTable items={sentPage.rows} sort={sentSort} />
              <Pager info={sentPage.info} className="px-4 pt-3 pb-2" />
            </Panel>
          ) : filtered ? (
            <EmptyNote title="No draft matches these filters" icon={SearchX}>
              Clear a filter to see more.
            </EmptyNote>
          ) : (
            <EmptyNote title="Nothing sent yet" icon={Send}>
              After you send an application, press “Sent it myself” on its draft.
            </EmptyNote>
          )}
        </TabsContent>
      </UrlTabs>
    </>
  );
}
