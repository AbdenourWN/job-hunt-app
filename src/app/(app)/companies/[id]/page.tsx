import { Briefcase } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompanyAvatar, EmptyNote, ExternalLink, PageLoading, Panel, ScoreRing, stagger, ToneBadge } from "@/components/bits";
import { CompanyStepForm, FindOpinionsButton, RemoveCompanyStepButton, ResearchAgainButton, WebsiteForm } from "@/components/company-parts";
import { COMPANY_SIZE_INFO, COMPANY_SOURCE_INFO, COMPANY_STAGE_INFO, DEV_ICON, DEV_INFO, sponsorInfo } from "@/components/company-stages";
import { STAGES } from "@/components/job-parts";
import { BackToList } from "@/components/list-memory";
import { REGISTERS } from "@/companies/registers";
import { candidateOf } from "@/candidate/candidate";
import { mayNeedSponsor, peerSearch } from "@/candidate/words";
import { messageCostLabel, opinionsCostLabel, peopleCost, researchCost } from "@/db/activity";
import { CompanyPeoplePanel } from "@/components/company-people";
import { contactsOfCompany, emailRunsOf } from "@/db/contacts";
import { getDb } from "@/db/client";
import { getCompany, jobsByCompany, stepsOf } from "@/db/companies";
import { activeRun } from "@/db/runs";
import { isRegisterCountry } from "@/db/schema";
import { ago, day, usd } from "@/lib/format";
import { countryInText, countryName } from "@/lib/places";

export default function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  return (
    <Suspense fallback={<PageLoading title="Company" />}>
      <CompanyView params={params} />
    </Suspense>
  );
}

async function CompanyView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const db = getDb();
  const company = /^\d+$/.test(id) ? getCompany(db, Number(id)) : undefined;
  if (!company) notFound();
  const stage = COMPANY_STAGE_INFO[company.stage];
  const sponsor = sponsorInfo(company.sponsor, company.country);
  const jobs = jobsByCompany(db).at(company);
  const steps = stepsOf(db, company.id);
  const register = isRegisterCountry(company.country) ? REGISTERS[company.country] : null;
  const visa = mayNeedSponsor(candidateOf(db));
  // Its site was read and showed no sign of your field: the paid part waits for you to ask.
  const quiet = !company.researchedAt && !!company.siteReadAt;
  const researching = activeRun(db, "research");
  const busy = !!researching && (researching.params as { companyIds?: number[] }).companyIds?.includes(company.id);
  const searching = activeRun(db, "opinions");
  const searchingHere = !!searching && !!(searching.params as { companyIds?: number[] }).companyIds?.includes(company.id);
  const opinions = company.opinions;
  const people = contactsOfCompany(db, company.id);
  const findingPeople = activeRun(db, "people");
  const peopleBusy = !!findingPeople && !!(findingPeople.params as { companyIds?: number[] }).companyIds?.includes(company.id);

  return (
    <>
      <div className="animate-rise">
        <BackToList to="/companies" />
        <div className="mt-3 flex min-w-0 items-start gap-4">
          <CompanyAvatar company={company.name} size={52} />
          <div className="min-w-0">
            <h1 className="text-[28px] leading-tight font-bold tracking-tight">{company.name}</h1>
            <p className="mt-1 text-muted-foreground">
              {countryName(company.country)}
              {company.town ? ` · ${company.town}` : ""} · added {ago(company.createdAt)}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <ToneBadge tone={stage.tone}>
                <stage.icon aria-hidden="true" />
                {stage.label}
              </ToneBadge>
              {(visa || company.sponsor !== "unknown") && (
                <ToneBadge tone={sponsor.tone}>
                  <sponsor.icon aria-hidden="true" />
                  {sponsor.label}
                </ToneBadge>
              )}
              {company.size && (
                <ToneBadge tone="gray" title={COMPANY_SIZE_INFO[company.size].hint}>
                  {COMPANY_SIZE_INFO[company.size].label}
                </ToneBadge>
              )}
              {company.devTeam && (
                <ToneBadge tone={DEV_INFO[company.devTeam].tone}>
                  <DEV_ICON aria-hidden="true" />
                  {DEV_INFO[company.devTeam].label}
                </ToneBadge>
              )}
              <ToneBadge tone="gray">{COMPANY_SOURCE_INFO[company.source]}</ToneBadge>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <ResearchAgainButton id={company.id} done={!!company.researchedAt} busy={!!busy} cost={`about ${usd(researchCost(db))}`} />
          {company.website && (
            <ExternalLink href={`https://${company.website}/`} className="text-sm">
              {company.website}
            </ExternalLink>
          )}
        </div>
      </div>

      <Panel
        title="What they do"
        description={
          company.researchedAt
            ? `Researched ${ago(company.researchedAt)}, from its own pages${company.board ? " and its job board" : ""}.`
            : quiet
              ? `Its site was read ${ago(company.siteReadAt)} and nothing there says it hires in your field, so no AI was paid. Press Research it if you know better.`
              : "Not researched yet: Research it reads its site and job board, then the AI sums it up."
        }
      >
        <div className="grid gap-3 text-sm">
          {company.summary && <p className="leading-relaxed">{company.summary}</p>}
          {company.devTeam && (
            <p>
              <span className="font-medium">{DEV_INFO[company.devTeam].label}</span>
              {company.devEvidence ? `: ${company.devEvidence}` : ""}
            </p>
          )}
          {company.researchNote && <p className="text-muted-foreground">{quiet ? "What it found" : "What the research couldn't do"}: {company.researchNote}.</p>}
          <div className="grid gap-1.5">
            <span className="text-muted-foreground">{company.website ? "Wrong website? Give the right one:" : "The app found no website. Give it, and it researches the company with it:"}</span>
            <WebsiteForm id={company.id} website={company.website} />
          </div>
        </div>
      </Panel>

      {company.fit && (
        <Panel title="Fit for you" description="Like a job's score: what they use, whether they hire at your level, and their sector against what you want.">
          <div className="flex flex-wrap items-start gap-5">
            <ScoreRing score={company.fit.score} size={64} />
            <div className="grid min-w-0 flex-1 gap-2 text-sm">
              <p className="text-muted-foreground">
                Stack {company.fit.stack} · Level {company.fit.level} · Direction {company.fit.direction}
              </p>
              {company.fit.reasons.length > 0 && (
                <ul className="grid gap-1">
                  {company.fit.reasons.map((r) => (
                    <li key={r}>+ {r}</li>
                  ))}
                </ul>
              )}
              {company.fit.gaps.length > 0 && (
                <ul className="grid gap-1 text-muted-foreground">
                  {company.fit.gaps.map((g) => (
                    <li key={g}>− {g}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Panel>
      )}

      <CompanyPeoplePanel
        companyId={company.id}
        company={company.name}
        peer={peerSearch(candidateOf(db))}
        found={people}
        busy={peopleBusy}
        cost={`about ${usd(peopleCost(db))}`}
        emailRuns={emailRunsOf(db, people?.people.map((p) => p.id) ?? [])}
        writing={(activeRun(db, "company-message")?.params as { companyId?: number } | undefined)?.companyId === company.id}
        messageCost={messageCostLabel(db)}
      />

      <div id="opinions" className="scroll-mt-6">
        <Panel
          title="What people say"
          description="From employee review sites, Reddit and news, as Claude saw them in web search results. The app can't open review sites to confirm a quote: weigh it as hearsay, not fact."
          action={<FindOpinionsButton id={company.id} done={!!opinions} busy={searchingHere} cost={opinionsCostLabel(db)} />}
        >
          {opinions ? (
            <div className="grid gap-3 text-sm">
              {opinions.ratings.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {opinions.ratings.map((r) => (
                    <a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer" className="outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full">
                      <ToneBadge tone={r.rating >= 4 ? "green" : r.rating >= 3.3 ? "blue" : "orange"}>
                        {r.site}: {r.rating} / 5{r.reviews ? ` (${r.reviews})` : ""}
                      </ToneBadge>
                    </a>
                  ))}
                </div>
              )}
              {opinions.points.length > 0 ? (
                <ul className="grid gap-2">
                  {opinions.points.map((p) => (
                    <li key={`${p.url}${p.text}`} className="flex gap-2.5 rounded-lg px-3 py-2 ring-1 ring-foreground/10">
                      <span aria-hidden="true" className={p.tone === "good" ? "text-(--tone-green-fg)" : p.tone === "bad" ? "text-(--tone-red-fg)" : "text-(--tone-orange-fg)"}>
                        {p.tone === "good" ? "+" : p.tone === "bad" ? "−" : "±"}
                      </span>
                      <div className="min-w-0">
                        <p>{p.text}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {p.topic} ·{" "}
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                            {p.source}
                          </a>
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Nothing people say about working there turned up.</p>
              )}
              <p className="text-xs text-muted-foreground">
                Searched {ago(opinions.at)}
                {opinions.notes ? `. ${opinions.notes}` : ""}
                {opinions.thrown ? ` ${opinions.thrown} without a usable source left out.` : ""}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {searchingHere ? "Searching now…" : "Not searched yet. Research does it by itself for companies that hire in your field when that is on in Settings, Automatic; this button does it now."}
            </p>
          )}
        </Panel>
      </div>

      {company.roleCount !== null && (
        <Panel title={`Open roles in your field (${company.roleCount})`} description={`On its job board${company.board ? ` (${company.board.split(":")[0]})` : ""}, as read ${ago(company.siteReadAt ?? company.researchedAt)}.`}>
          {company.roles?.length ? (
            <ul className="grid gap-2">
              {company.roles.map((r) => (
                <li key={r.url} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ring-1 ring-foreground/10">
                  <ExternalLink href={r.url}>{r.title}</ExternalLink>
                  {r.location && <span className="text-xs text-muted-foreground">{r.location}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None open right now.</p>
          )}
        </Panel>
      )}

      <Panel title="Visa sponsorship" description={register ? "What the register says. Being listed means the company can sponsor a visa, not that it does for every role." : `The app reads no list of visa sponsors for ${countryInText(company.country)}, so it goes by what the company's own site says.`}>
        <div className="grid gap-2 text-sm">
          {!register ? (
            !company.sponsorEvidence && <p>{company.siteReadAt || company.researchedAt ? "Nothing on the pages it read mentions visas or help with moving. Ask when you write to them." : "Research looks for it on its pages."}</p>
          ) : company.sponsor === "unknown" || company.sponsor === "likely" ? (
            <p>
              No name on the{" "}
              <a href={register.page} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {register.name}
              </a>{" "}
              matches “{company.name}”. It may be listed under another legal name: search the register for it to be sure.
            </p>
          ) : (
            <p>
              {company.sponsor === "register" ? "Listed" : "A similar name is listed"} on the{" "}
              <a href={register.page} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {register.name}
              </a>{" "}
              as <span className="font-medium">{company.registerName}</span>
              {company.registerNumber ? ` (KvK ${company.registerNumber})` : ""}
              {company.town ? `, ${company.town}` : ""}.
              {company.sponsor === "similar" && " Check it's the same company before you count on it."}
            </p>
          )}
          {company.sponsorEvidence && (
            <p>
              Its site says: “{company.sponsorEvidence.quote}”{" "}
              <ExternalLink href={company.sponsorEvidence.url} className="text-xs">
                source
              </ExternalLink>
            </p>
          )}
          {company.why && <p className="text-muted-foreground">Why the AI picked it: {company.why}</p>}
        </div>
      </Panel>

      <Panel title="Your jobs here" description={`Jobs you collected at this company in ${countryInText(company.country)}.`}>
        {jobs.length ? (
          <ul className="grid gap-2">
            {jobs.map((j, i) => (
              <li key={j.id} className="animate-rise" style={stagger(i)}>
                <Link href={`/jobs/${j.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ring-1 ring-foreground/10 transition-colors hover:bg-muted/40">
                  <span className="font-medium">{j.title}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {j.score !== null && <ToneBadge tone="blue">Score {j.score}</ToneBadge>}
                    <ToneBadge tone={STAGES[j.stage].tone}>{STAGES[j.stage].label}</ToneBadge>
                    {j.sentAt && <ToneBadge tone="green">Sent</ToneBadge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote title="No jobs from them yet" icon={Briefcase}>
            When a collect finds one here, it shows up.
          </EmptyNote>
        )}
      </Panel>

      <Panel title="Tracker" description="Move it along as you go, or add a note. Nothing is sent anywhere.">
        <div className="grid gap-4">
          {steps.length > 0 && (
            <ol className="grid gap-2">
              {steps.map((s) => (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg px-3 py-2 ring-1 ring-foreground/10">
                  <div className="min-w-0 text-sm">
                    <span className="text-muted-foreground">{day(s.createdAt)}</span>
                    {s.stage && <span className="ml-2 font-medium">Moved to {COMPANY_STAGE_INFO[s.stage].label}</span>}
                    {s.note && <p className="mt-0.5 whitespace-pre-wrap">{s.note}</p>}
                  </div>
                  <RemoveCompanyStepButton id={s.id} />
                </li>
              ))}
            </ol>
          )}
          <CompanyStepForm companyId={company.id} stage={company.stage} />
        </div>
      </Panel>
    </>
  );
}
