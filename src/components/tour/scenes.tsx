"use client";

/**
 * The tour's example pages: each looks like the page it stands for, built from the same parts, with invented jobs,
 * companies and drafts marked "Example". Nothing here is saved anywhere. A feature that is still closed shows its
 * lock, as on the real page, and opens the moment the tour sets it up.
 */
import {
  AppWindow,
  Archive,
  BookUser,
  Briefcase,
  CalendarDays,
  Check,
  ChevronLeft,
  DatabaseBackup,
  ExternalLink,
  FileText,
  FlaskConical,
  Gauge,
  Hourglass,
  Link2,
  Mail,
  MailSearch,
  MessageSquareText,
  Minus,
  Radar,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Timer,
  Trash2,
  Users,
  WandSparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { CompanyAvatar, PageHeader, Panel, ScoreRing, StatTile, stagger, ToneBadge, TONES, type Tone } from "@/components/bits";
import { LockedButton, useClosed } from "@/components/gates";
import { STAGE_INFO } from "@/components/stages";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const BRAND = "bg-brand font-semibold text-primary-foreground shadow-[0_0_28px_-8px_var(--brand-2)] hover:bg-brand";

function Example() {
  return (
    <ToneBadge tone="orange">
      <FlaskConical aria-hidden="true" />
      Example
    </ToneBadge>
  );
}

const JOBS: { score: number; title: string; company: string; place: string; mode: string; tone: Tone }[] = [
  { score: 88, title: "Email Marketing Specialist", company: "Acme", place: "Lisbon, Portugal", mode: "Hybrid", tone: "blue" },
  { score: 82, title: "Marketing Specialist", company: "Globex", place: "Madrid, Spain", mode: "Hybrid", tone: "blue" },
  { score: 74, title: "Content Marketer", company: "Hooli", place: "Amsterdam, Netherlands", mode: "Remote", tone: "green" },
];

function Count({ n, tone }: { n: number; tone: Tone }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", TONES[tone])}>{n}</span>;
}

function InboxScene() {
  return (
    <>
      <PageHeader
        title="Inbox"
        description="3 jobs scored 70 or more · last collect just now"
        actions={
          <Button data-tour="collect" size="lg" className={cn(BRAND, "h-10 px-4")}>
            <RefreshCw aria-hidden="true" />
            Collect now
          </Button>
        }
      />
      <div className="flex flex-wrap gap-3">
        <StatTile index={0} label="Best fits" value={3} hint="scored 70 or more, not drafted yet" icon={Sparkles} tone="green" />
        <StatTile index={1} label="Ready to review" value={1} hint="drafted, waiting for you" icon={FileText} tone="violet" />
        <StatTile index={2} label="In the checks" value={0} hint="waiting for the free checks or the fit check" icon={Hourglass} tone="orange" />
        <StatTile index={3} label="Dropped" value={1} hint="each with its reason, restore any" icon={Archive} tone="gray" />
      </div>
      <Tabs defaultValue="best" className="animate-rise">
        <TabsList className="flex-wrap p-1 group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="best" className="h-9 gap-2 px-3.5">
            Score 70 or more <Count n={3} tone="green" />
          </TabsTrigger>
          <TabsTrigger value="below" className="h-9 gap-2 px-3.5">
            Below 70 <Count n={0} tone="blue" />
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Card data-tour="jobs" className="animate-rise gap-0 py-1">
        <Table className="min-w-[640px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-20 pl-4">Score</TableHead>
              <TableHead>Job</TableHead>
              <TableHead>Place</TableHead>
              <TableHead>Found</TableHead>
              <TableHead className="pr-4">
                <span className="sr-only">Notes</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {JOBS.map((job, i) => (
              <TableRow key={job.title} className="animate-rise hover:bg-transparent" style={stagger(i)}>
                <TableCell className="py-2.5 pl-4">
                  <ScoreRing score={job.score} />
                </TableCell>
                <TableCell className="whitespace-normal">
                  <div className="flex items-center gap-3">
                    <CompanyAvatar company={job.company} />
                    <div className="min-w-0">
                      <div className="leading-snug font-semibold">{job.title}</div>
                      <div className="mt-0.5 text-[13px] text-muted-foreground">{job.company}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <div className="flex flex-col items-start gap-1">
                    <span className="text-foreground/85">{job.place}</span>
                    <ToneBadge tone={job.tone} className="h-5 text-[11px]">
                      {job.mode}
                    </ToneBadge>
                  </div>
                </TableCell>
                <TableCell className="text-foreground/80">today</TableCell>
                <TableCell className="pr-4 text-right">
                  <Example />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}

/** The top of a job's page and of its draft's: the company, the role, where, and its badges. */
function JobHead({ back, badges }: { back: string; badges: ReactNode }) {
  return (
    <>
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ChevronLeft className="size-4" aria-hidden="true" />
        {back}
      </span>
      <div className="mt-3 flex min-w-0 items-start gap-4">
        <CompanyAvatar company="Acme" size={52} />
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight">Email Marketing Specialist</h1>
          <p className="mt-1 text-muted-foreground">Acme · Lisbon, Portugal</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {badges}
            <Example />
          </div>
        </div>
      </div>
    </>
  );
}

const FITS = ["Four years of email campaigns, and the job asks for three.", "You know HubSpot, which they use every day.", "Hybrid in Lisbon, one of your places."];

function JobScene() {
  return (
    <>
      <div className="animate-rise">
        <JobHead
          back="Inbox"
          badges={
            <>
              <ToneBadge tone="blue">Scored</ToneBadge>
              <ToneBadge tone="gray">Hybrid</ToneBadge>
            </>
          }
        />
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <ScoreRing score={88} size={44} />
          <Button variant="outline" size="lg">
            <ExternalLink aria-hidden="true" />
            Open the posting
          </Button>
          <Button data-tour="draft" variant="outline" size="lg">
            <FileText aria-hidden="true" />
            Draft this
            <span className="text-xs font-normal text-muted-foreground">about $0.05</span>
          </Button>
          <Button variant="outline" size="lg">
            <Send aria-hidden="true" />
            Sent it myself
          </Button>
          <Button variant="destructive" size="lg">
            <Trash2 aria-hidden="true" />
            Drop…
          </Button>
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Panel title="Why it fits" description="Score 88 of 100">
          <ul className="grid gap-2.5 text-sm">
            {FITS.map((line) => (
              <li key={line} className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-(--tone-green-fg)" aria-hidden="true" />
                {line}
              </li>
            ))}
            <li className="flex gap-2.5">
              <Minus className="mt-0.5 size-4 shrink-0 text-(--tone-orange-fg)" aria-hidden="true" />
              They would like some Figma, which isn&apos;t in your CV.
            </li>
          </ul>
        </Panel>
        <Panel title="The posting">
          <p className="text-sm leading-relaxed text-muted-foreground">We are looking for an email marketing specialist to plan and send our newsletters, and to grow our list in Portugal and Spain.</p>
        </Panel>
      </div>
    </>
  );
}

/** A page of a CV or a letter, drawn small: a name at the top and lines of text. */
function Paper({ title, lines }: { title: string; lines: number }) {
  return (
    <Card className="animate-rise gap-3">
      <CardHeader>
        <CardTitle className="font-semibold">{title}</CardTitle>
        <CardAction>
          <Button variant="outline" size="sm">
            <ExternalLink aria-hidden="true" />
            Open
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className="h-64 overflow-hidden rounded-lg bg-white px-7 py-5 text-[#222] ring-1 ring-black/10">
          <p className="text-center font-serif text-[17px] font-bold text-[#1f3864]">Dana Tester</p>
          <p className="mb-3 text-center font-serif text-[10px]">Marketing Specialist, Content and Email</p>
          {Array.from({ length: lines }, (_, i) => (
            <div
              key={i}
              className="rounded-sm"
              style={{ height: i % 5 === 0 ? 7 : 5, width: i % 5 === 0 ? "34%" : `${96 - ((i * 17) % 30)}%`, background: i % 5 === 0 ? "#1f3864" : "#c9ced8", marginTop: i % 5 === 0 ? 12 : 6 }}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** A draft in Review: applying, then the CV and letter. Two stops use it. */
function ReviewScene() {
  const fill = useClosed("fill");
  return (
    <>
      <div className="animate-rise">
        <JobHead back="Review" badges={<ToneBadge tone="violet">Draft #1 · just now</ToneBadge>} />
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <ScoreRing score={88} size={44} />
          <Button variant="outline" size="lg">
            <Briefcase aria-hidden="true" />
            Job page
          </Button>
          <Button variant="outline" size="lg">
            <FileText aria-hidden="true" />
            Draft again
          </Button>
        </div>
      </div>
      <div data-tour="apply">
        <Panel title="Apply" description="The app fills the form in the apply browser and never presses Submit: you read it there, fix anything, and submit it yourself.">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {fill ? (
                <LockedButton closed={fill} label="Open and fill the form" size="lg" />
              ) : (
                <Button size="lg" className={BRAND}>
                  <WandSparkles aria-hidden="true" />
                  Open and fill the form
                </Button>
              )}
              <Button variant="outline" size="lg">
                <ExternalLink aria-hidden="true" />
                Open without filling
              </Button>
            </div>
            <Button variant="outline" size="lg">
              <Send aria-hidden="true" />
              Sent it myself
            </Button>
          </div>
        </Panel>
      </div>
      <div data-tour="previews" className="grid gap-5 md:grid-cols-2">
        <Paper title="CV" lines={22} />
        <Paper title="Cover letter" lines={14} />
      </div>
    </>
  );
}

const APPLICATIONS = [
  { title: "Marketing Specialist", company: "Globex", stage: STAGE_INFO.interview, note: "Replied yesterday" },
  { title: "Content Marketer", company: "Hooli", stage: STAGE_INFO.sent, note: "Sent 3 days ago" },
];

function ApplicationsScene() {
  const gmail = useClosed("mailCheck");
  return (
    <>
      <PageHeader
        title="Applications"
        description="2 applications you sent"
        actions={
          gmail ? (
            <LockedButton closed={gmail} label="Check Gmail" size="lg" />
          ) : (
            <Button variant="outline" size="lg">
              <MailSearch aria-hidden="true" />
              Check Gmail
            </Button>
          )
        }
      />
      <div className="flex flex-wrap gap-3">
        <StatTile index={0} label="Sent" value={1} hint="waiting for an answer" icon={Send} tone="blue" />
        <StatTile index={1} label="Interview" value={1} hint="coming up" icon={CalendarDays} tone="orange" />
        <StatTile index={2} label="Offer" value={0} hint="none yet" icon={Sparkles} tone="green" />
        <StatTile index={3} label="Rejected" value={0} hint="none yet" icon={X} tone="gray" />
      </div>
      <div data-tour="applications">
        <Panel flush title="Newest first" className="pb-1">
          <Table className="min-w-[560px]">
            <TableBody>
              {APPLICATIONS.map((a, i) => (
                <TableRow key={a.title} className="animate-rise hover:bg-transparent" style={stagger(i)}>
                  <TableCell className="py-3 pl-4 whitespace-normal">
                    <div className="flex items-center gap-3">
                      <CompanyAvatar company={a.company} />
                      <div className="min-w-0">
                        <div className="leading-snug font-semibold">{a.title}</div>
                        <div className="text-[13px] text-muted-foreground">{a.company}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={a.stage.tone}>
                      <a.stage.icon aria-hidden="true" />
                      {a.stage.label}
                    </ToneBadge>
                  </TableCell>
                  <TableCell className="text-foreground/80">{a.note}</TableCell>
                  <TableCell className="pr-4 text-right">
                    <Example />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </>
  );
}

function CompanyCard({ name, where, tag }: { name: string; where: string; tag: { tone: Tone; label: string } }) {
  return (
    <Card className="animate-rise">
      <CardContent className="grid gap-3">
        <div className="flex items-center gap-3">
          <CompanyAvatar company={name} size={42} />
          <div>
            <div className="font-semibold">{name}</div>
            <div className="text-sm text-muted-foreground">{where}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <ToneBadge tone={tag.tone}>{tag.label}</ToneBadge>
          <Example />
        </div>
        <p className="text-sm text-muted-foreground">Hires marketing people and writes about its email work.</p>
        <div>
          <Button variant="outline" size="lg">
            <Users aria-hidden="true" />
            Find people
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CompaniesScene() {
  return (
    <>
      <PageHeader
        title="Companies"
        description="2 companies to look at"
        actions={
          <Button data-tour="find" size="lg" className={cn(BRAND, "h-10 px-4")}>
            <Search aria-hidden="true" />
            Find new companies
          </Button>
        }
      />
      <div data-tour="companies" className="grid gap-4 md:grid-cols-2">
        <CompanyCard name="Initech" where="Lisbon, 200 people" tag={{ tone: "green", label: "Hiring now" }} />
        <CompanyCard name="Acme" where="Madrid, 80 people" tag={{ tone: "blue", label: "Good match" }} />
      </div>
    </>
  );
}

function AddScene() {
  return (
    <>
      <PageHeader title="Add a job" description="Found one yourself? Paste its link." />
      <div data-tour="add">
        <Panel>
          <div className="flex flex-wrap gap-2.5">
            <div className="flex h-12 min-w-0 flex-[1_1_16rem] items-center gap-2 rounded-lg border border-input bg-background px-3.5 text-muted-foreground">
              <Link2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">https://example.com/jobs/marketing-specialist</span>
            </div>
            <Button className={cn(BRAND, "h-12 px-5 text-[15px]")}>
              <Sparkles aria-hidden="true" />
              Read it
            </Button>
          </div>
        </Panel>
      </div>
    </>
  );
}

const RUNS: { icon: LucideIcon; tone: Tone; title: string; detail: string; when: string }[] = [
  { icon: Radar, tone: "green", title: "Collected jobs", detail: "3 new jobs found", when: "2 min ago" },
  { icon: Gauge, tone: "blue", title: "Scored jobs", detail: "3 jobs scored", when: "1 min ago" },
  { icon: FileText, tone: "violet", title: "Wrote a draft", detail: "Email Marketing Specialist at Acme", when: "just now" },
];

function ActivityScene() {
  return (
    <>
      <PageHeader title="Activity" description="What the app did, and what the AI cost" />
      <div className="flex flex-wrap gap-3">
        <StatTile index={0} label="AI today" value="$0.12" hint="of $2.00" icon={Gauge} tone="blue" />
        <StatTile index={1} label="Last 7 days" value="$0.12" hint="3 requests" icon={CalendarDays} tone="violet" />
        <StatTile index={2} label="A draft" value="$0.05" hint="on average" icon={FileText} tone="orange" />
      </div>
      <div data-tour="activity">
        <Panel flush title="Runs" description="The worker's work" className="pb-1">
          <ul className="divide-y">
            {RUNS.map((run, i) => (
              <li key={run.title} className="flex animate-rise items-center gap-3 px-4 py-3" style={stagger(i)}>
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", TONES[run.tone])}>
                  <run.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{run.title}</span>
                  <span className="block text-sm text-muted-foreground">{run.detail}</span>
                </span>
                <span className="text-sm text-muted-foreground">{run.when}</span>
                <Example />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

const TABS: { value: string; label: string; icon: LucideIcon }[] = [
  { value: "automatic", label: "Automatic", icon: Timer },
  { value: "ai", label: "AI", icon: Sparkles },
  { value: "search", label: "Search", icon: Search },
  { value: "answers", label: "Answers", icon: MessageSquareText },
  { value: "profile", label: "Profile", icon: BookUser },
  { value: "gmail", label: "Email", icon: Mail },
  { value: "browser", label: "Apply browser", icon: AppWindow },
  { value: "data", label: "Your data", icon: DatabaseBackup },
];

function SettingsScene() {
  return (
    <>
      <PageHeader title="Settings" description="Changes count from the next request or collect." />
      <Tabs defaultValue="profile" className="animate-rise gap-4">
        <TabsList data-tour="settings-tabs" className="flex-wrap p-1 group-data-horizontal/tabs:h-auto">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="h-9 px-3.5">
              <t.icon aria-hidden="true" />
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <Panel title="Profile" description="What the AI knows about you, and the CV it starts from.">
        <div className="h-32" />
      </Panel>
    </>
  );
}

const SCENES = [InboxScene, JobScene, ReviewScene, ReviewScene, ApplicationsScene, CompaniesScene, AddScene, ActivityScene, SettingsScene];

/** The example page a stop is on. */
export function TourScene({ stop }: { stop: number }) {
  const Scene = SCENES[stop] ?? InboxScene;
  return <Scene />;
}
