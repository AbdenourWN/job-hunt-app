import { Building2, ChevronRight, SearchX } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompanyAvatar, EmptyNote, PageHeader, PageLoading, Panel, ScoreRing, stagger, StatTile, ToneBadge } from "@/components/bits";
import { candidateOf } from "@/candidate/candidate";
import { mayNeedSponsor } from "@/candidate/words";
import { NextUpPanel } from "@/components/company-next";
import { FindPeopleTopButton, ReadRegisterButton, ResearchCompaniesButton } from "@/components/company-parts";
import { CompanySearch } from "@/components/company-search";
import { COMPANY_SIZE_INFO, COMPANY_SOURCE_INFO, COMPANY_STAGE_INFO, DEV_ICON, DEV_INFO, sponsorInfo } from "@/components/company-stages";
import { FilterBar } from "@/components/job-actions";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { REGISTERS } from "@/companies/registers";
import { findCosts, opinionsCostLabel, peopleCost, researchCost } from "@/db/activity";
import { getDb } from "@/db/client";
import { bestScore, jobsByCompany, listCompanies, nextUp, topWithoutPeople, unresearched, type Company, type CompanyJob } from "@/db/companies";
import { activeRun, lastEnded } from "@/db/runs";
import { COMPANY_SIZES, COMPANY_SOURCES, COMPANY_SPONSOR, COMPANY_STAGES, DEV_TEAM, isRegisterCountry, type CompanyStage, type RegisterCountry } from "@/db/schema";
import { getSetting } from "@/db/settings";
import { ago, day, usd } from "@/lib/format";
import { COUNTRIES, countryInText, countryName } from "@/lib/places";
import { listCountries } from "@/sources/locations";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { sorted, type SortList } from "@/lib/sort";
import { cn } from "@/lib/utils";

export default function CompaniesPage({ searchParams }: PageProps<"/companies">) {
  return (
    <Suspense fallback={<PageLoading title="Companies" />}>
      <Companies searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const SORT: SortList = { list: "companies", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { added: "desc", updated: "desc", company: "asc", stage: "asc", fit: "desc" }, fallback: "added" };
const BY = {
  added: (c: Company) => c.createdAt,
  updated: (c: Company) => c.updatedAt,
  company: (c: Company) => c.name.toLowerCase(),
  stage: (c: Company) => COMPANY_STAGES.indexOf(c.stage),
  fit: (c: Company) => c.fit?.score ?? -1,
};

/** The register's state: how many sponsors, when it says it was updated, when the app read it. */
function RegisterLine({ country }: { country: RegisterCountry }) {
  const db = getDb();
  const state = getSetting(db, "registers")[country];
  const reading = activeRun(db, "register");
  const failed = lastEnded(db, "register");
  const register = REGISTERS[country];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span>
        <a href={register.page} target="_blank" rel="noreferrer" className="font-medium text-foreground/90 hover:underline">
          {register.name}
        </a>
        {state ? `: ${state.count.toLocaleString("en-GB")} sponsors${state.listedOn ? `, updated ${day(state.listedOn)}` : ""}, read ${ago(state.fetchedAt)}` : ": not read yet. The first search reads it."}
      </span>
      <ReadRegisterButton country={country} busy={!!reading} read={!!state} />
      {failed?.status === "failed" && (failed.params as { country?: string }).country === country && <span className="text-(--tone-red-fg)">Last reading failed: {failed.error}</span>}
    </div>
  );
}

function SourceNote({ company, jobs }: { company: Company; jobs: CompanyJob[] }) {
  if (company.source === "jobs") return <>{jobs.length ? `From ${jobs.length} of your jobs` : "From your jobs"}</>;
  return (
    <>
      {COMPANY_SOURCE_INFO[company.source]}
      {company.why ? `: ${company.why}` : ""}
    </>
  );
}

function Row({ company, jobs, visa, index }: { company: Company; jobs: CompanyJob[]; visa: boolean; index: number }) {
  const stage = COMPANY_STAGE_INFO[company.stage];
  const sponsor = sponsorInfo(company.sponsor, company.country);
  const best = bestScore(jobs);
  return (
    <TableRow className="group/row relative animate-rise" style={stagger(index)}>
      <TableCell className="py-3 pl-4 whitespace-normal">
        <div className="flex items-center gap-3">
          <CompanyAvatar company={company.name} />
          <div className="min-w-0">
            <Link href={`/companies/${company.id}`} className="leading-snug font-semibold outline-none transition-colors after:absolute after:inset-0 group-hover/row:text-primary focus-visible:underline">
              {company.name}
            </Link>
            <p className="line-clamp-1 text-[13px] text-muted-foreground">
              {countryName(company.country)}
              {company.town ? `, ${company.town}` : ""} · <SourceNote company={company} jobs={jobs} />
              {best !== null ? ` · best score ${best}` : ""}
            </p>
            {company.summary && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{company.summary}</p>}
          </div>
        </div>
      </TableCell>
      <TableCell>{company.fit ? <ScoreRing score={company.fit.score} /> : <span className="text-xs text-muted-foreground">{company.researchedAt || company.siteReadAt ? "–" : "Not yet"}</span>}</TableCell>
      <TableCell className="whitespace-normal">
        <div className="flex flex-wrap gap-1.5">
          {visa && company.sponsor !== "unknown" && (
            <ToneBadge tone={sponsor.tone} title={company.registerName ? `Listed as ${company.registerName}` : undefined}>
              <sponsor.icon aria-hidden="true" />
              {sponsor.label}
            </ToneBadge>
          )}
          {company.size && (
            <ToneBadge tone="gray" title={COMPANY_SIZE_INFO[company.size].hint}>
              {COMPANY_SIZE_INFO[company.size].label}
            </ToneBadge>
          )}
          {!company.researchedAt && company.siteReadAt && (
            <ToneBadge tone="gray" title={company.researchNote ?? undefined}>
              No sign of your field
            </ToneBadge>
          )}
          {company.devTeam && (
            <ToneBadge tone={DEV_INFO[company.devTeam].tone} title={company.devEvidence ?? undefined}>
              <DEV_ICON aria-hidden="true" />
              {DEV_INFO[company.devTeam].label}
            </ToneBadge>
          )}
        </div>
      </TableCell>
      <TableCell>
        <ToneBadge tone={stage.tone}>
          <stage.icon aria-hidden="true" />
          {stage.label}
        </ToneBadge>
      </TableCell>
      <TableCell className="text-foreground/80">{ago(company.createdAt)}</TableCell>
      <TableCell className="pr-4 text-right">
        <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover/row:translate-x-0.5" aria-hidden="true" />
      </TableCell>
    </TableRow>
  );
}

async function Companies({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const every = listCompanies(db);
  const jobs = jobsByCompany(db);
  const visa = mayNeedSponsor(candidateOf(db));
  const country = COUNTRIES.find((c) => c.code === one(params.country))?.code ?? null;
  const all = country ? every.filter((c) => c.country === country) : every;
  const q = one(params.q).trim().toLowerCase();
  const stage = COMPANY_STAGES.find((s) => s === one(params.stage));
  const sponsor = COMPANY_SPONSOR.find((s) => s === one(params.sponsor));
  const dev = [...DEV_TEAM, "none" as const, "quiet" as const].find((d) => d === one(params.dev));
  const source = COMPANY_SOURCES.find((s) => s === one(params.source));
  const size = COMPANY_SIZES.find((s) => s === one(params.size));
  const inYourField = (c: Company) => (dev === "none" ? !c.researchedAt && !c.siteReadAt : dev === "quiet" ? !c.researchedAt && !!c.siteReadAt : c.devTeam === dev);
  const matching = all.filter(
    (c) => (!q || c.name.toLowerCase().includes(q) || (c.registerName ?? "").toLowerCase().includes(q)) && (!stage || c.stage === stage) && (!sponsor || c.sponsor === sponsor) && (!source || c.source === source) && (!size || c.size === size) && (!dev || inYourField(c)),
  );
  const sort = await askedSort(params, SORT);
  const shown = slicePage(sorted(matching, sort, BY), await askedPage(params, { list: "companies", pageParam: "page", perParam: "per" }));
  const count = (s: CompanyStage) => all.filter((c) => c.stage === s).length;
  const searching = activeRun(db, "companies");
  const last = lastEnded(db, "companies");
  const researching = activeRun(db, "research");
  const finding = activeRun(db, "people");
  const idsOf = (run: typeof researching) => (run?.params as { companyIds?: number[] } | undefined)?.companyIds ?? [];
  const yours = listCountries(getSetting(db, "locationLists"));
  const withCompanies = [...new Set(every.map((c) => c.country))].map((code) => ({ code, name: countryName(code), n: every.filter((c) => c.country === code).length })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const stageHref = (s: CompanyStage) => {
    const query = new URLSearchParams({ ...(country ? { country } : {}), ...(stage === s ? {} : { stage: s }) }).toString();
    return query ? `/companies?${query}` : "/companies";
  };

  return (
    <>
      <PageHeader
        title="Companies"
        description="Employers to write to before they post a job, in any country. Nothing is sent without you."
        actions={
          <>
            <FindPeopleTopButton country={country} available={topWithoutPeople(db, country, 25).length} each={peopleCost(db)} busy={!!finding} />
            <ResearchCompaniesButton country={country} count={unresearched(db, country).length} each={researchCost(db)} busy={!!researching} />
          </>
        }
      />
      <NextUpPanel list={nextUp(db, all, jobs, { visa })} visa={visa} researchCost={`about ${usd(researchCost(db))}`} peopleCost={`about ${usd(peopleCost(db))}`} researching={idsOf(researching)} finding={idsOf(finding)} />
      <CompanySearch
        key={country ?? "all"}
        yours={yours.map((code) => ({ code, name: countryName(code) }))}
        others={COUNTRIES.filter((c) => !yours.includes(c.code))}
        country={country}
        prefs={getSetting(db, "companyPrefs")}
        costs={findCosts(db)}
        visa={visa}
        most={getSetting(db, "companiesPerRun")}
        busy={!!searching}
        open={!every.length}
      >
        <div className="grid gap-1.5 text-sm text-muted-foreground">
          <p>
            Research then reads each site and job board for free, and pays the AI only for companies that show a sign of your field. What people say about them costs {opinionsCostLabel(db)} each, under your daily cap.
          </p>
          {visa && yours.filter(isRegisterCountry).map((c) => <RegisterLine key={c} country={c} />)}
        </div>
      </CompanySearch>
      {last && (
        <p className={cn("text-sm", last.status === "failed" ? "text-(--tone-red-fg)" : "text-muted-foreground")}>
          Last search {ago(last.finishedAt)}
          {last.status === "failed" ? " failed" : ""}: {last.summary ?? last.error}
        </p>
      )}
      {all.length ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {(["found", "researched", "people", "contacted", "replied", "interview"] as const).map((s, i) => (
              <StatTile
                key={s}
                index={i}
                label={COMPANY_STAGE_INFO[s].label}
                value={count(s)}
                hint={COMPANY_STAGE_INFO[s].hint}
                icon={COMPANY_STAGE_INFO[s].icon}
                tone={COMPANY_STAGE_INFO[s].tone}
                href={stageHref(s)}
              />
            ))}
          </div>
          <FilterBar
            path="/companies"
            q={one(params.q)}
            searching="company name"
            keep={["per", "sort", "dir"]}
            selects={[
              ...(withCompanies.length > 1 || country
                ? [{ name: "country", label: "Country", value: country ?? "", emptyValue: "", options: [{ value: "", label: "Any country" }, ...withCompanies.map((c) => ({ value: c.code, label: `${c.name} (${c.n})` }))] }]
                : []),
              {
                name: "stage",
                label: "Stage",
                value: stage ?? "",
                emptyValue: "",
                options: [{ value: "", label: "Any stage" }, ...COMPANY_STAGES.map((s) => ({ value: s, label: `${COMPANY_STAGE_INFO[s].label} (${count(s)})` }))],
              },
              ...(visa
                ? [{ name: "sponsor", label: "Sponsor", value: sponsor ?? "", emptyValue: "", options: [{ value: "", label: "Any sponsor status" }, ...COMPANY_SPONSOR.map((x) => ({ value: x, label: `${sponsorInfo(x, country).label} (${all.filter((c) => c.sponsor === x).length})` }))] }]
                : []),
              {
                name: "size",
                label: "Size",
                value: size ?? "",
                emptyValue: "",
                options: [{ value: "", label: "Any size" }, ...COMPANY_SIZES.map((x) => ({ value: x, label: `${COMPANY_SIZE_INFO[x].label} (${all.filter((c) => c.size === x).length})` }))],
              },
              {
                name: "dev",
                label: "Your field",
                value: dev ?? "",
                emptyValue: "",
                options: [{ value: "", label: "Any field" }, ...DEV_TEAM.map((d) => ({ value: d, label: DEV_INFO[d].label })), { value: "none", label: "Not researched yet" }, { value: "quiet", label: "No sign of your field" }],
              },
              {
                name: "source",
                label: "From",
                value: source ?? "",
                emptyValue: "",
                options: [{ value: "", label: "Found anywhere" }, ...COMPANY_SOURCES.map((x) => ({ value: x, label: COMPANY_SOURCE_INFO[x] }))],
              },
            ]}
          />
          {matching.length ? (
            <Panel flush className="pb-1">
              <Table className="min-w-[940px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <SortHead sort={sort} column="company" className="w-[40%] pl-4">
                      Company
                    </SortHead>
                    <SortHead sort={sort} column="fit" className="w-20">
                      Fit
                    </SortHead>
                    <TableHead>What it is</TableHead>
                    <SortHead sort={sort} column="stage">Stage</SortHead>
                    <SortHead sort={sort} column="added" className="w-32">
                      Added
                    </SortHead>
                    <TableHead className="w-10 pr-4">
                      <span className="sr-only">Open</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.rows.map((c, i) => (
                    <Row key={c.id} company={c} jobs={jobs.at(c)} visa={visa} index={i} />
                  ))}
                </TableBody>
              </Table>
              <Pager info={shown.info} className="px-4 pt-3 pb-2" />
            </Panel>
          ) : (
            <EmptyNote title="No company matches these filters" icon={SearchX}>
              Clear a filter to see more, or open Find new companies above.
            </EmptyNote>
          )}
        </>
      ) : (
        <EmptyNote title={country && every.length ? `No companies in ${countryInText(country)} yet` : "No companies yet"} icon={Building2}>
          Pick how to search above and press Find companies. Your jobs only is free.
        </EmptyNote>
      )}
    </>
  );
}
