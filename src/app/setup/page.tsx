/**
 * Setup. The first time: five steps with one button that saves each, and the app opens after the last. Once that is
 * done, the same address lists every part, to change one or to set up what you left for later.
 */
import { ArrowLeft, Check, Lock } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { GateSync } from "@/components/gates";
import { Logo } from "@/components/logo";
import { ImportFailed, ImportReading } from "@/components/profile/import-reading";
import { AutoPanel, BrowserPanel, GmailPanel, SendingPanel } from "@/components/settings-panels";
import { AboutStep } from "@/components/setup/about-step";
import { AiStep } from "@/components/setup/ai-step";
import { GuideSteps } from "@/components/setup/guide-steps";
import { JobsStep } from "@/components/setup/jobs-step";
import { PartRows, ReadyStep, type ReadyRow } from "@/components/setup/ready-step";
import { ResumeCheck, ResumeStart } from "@/components/setup/resume-step";
import { StepBar } from "@/components/setup/step";
import { CheckAgain, DoneButton } from "@/components/setup/wizard-bits";
import { getDb, type AppDb } from "@/db/client";
import { getImport, latestImport } from "@/db/imports";
import { getSetting } from "@/db/settings";
import { countryName, countryInText } from "@/lib/places";
import { ALL_COUNTRIES } from "@/lib/all-countries";
import { ago, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEVEL_NAMES } from "@/sources/freehire-vocab";
import { loadCv, ProfileError } from "@/profile/load";
import { importState, ownData } from "@/profile/review-data";
import { aboutOf, homeFrom, languagesFrom } from "@/search/about";
import { checkSetup, type SetupChecks } from "@/setup/checks";
import { closedFeatures } from "@/setup/gates";
import { GUIDE, SHORT, type StepGuide } from "@/setup/guide";
import { setupState } from "@/setup/state";
import { dealBreakers, setupList } from "@/setup/steps";
import { OPTIONAL_STEPS, pageFor, stepsLeft, WIZARD, WIZARD_LABELS, type OptionalStep, type WizardStep } from "@/setup/wizard";

type Params = Record<string, string | string[] | undefined>;
const at = (step: string) => `/setup?step=${step}`;

export default function SetupPage({ searchParams }: PageProps<"/setup">) {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-sm text-muted-foreground">Checking your setup…</main>}>
      <Setup searchParams={searchParams} />
    </Suspense>
  );
}

async function Setup({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const checks = await checkSetup(db);
  const left = stepsLeft(db, checks);
  const finished = !!setupState(db).finishedAt;
  const asked = pageFor(typeof params.step === "string" ? params.step : undefined);
  const gates = <GateSync closed={await closedFeatures(db)} />;

  if (finished) {
    const optional = OPTIONAL_STEPS.find((s) => s === asked);
    const step = WIZARD.find((s) => s === asked && s !== "ready");
    return (
      <Frame top={<BackToApp />}>
        {gates}
        {optional ? <OptionalPage step={optional} checks={checks} /> : step ? <WizardBody key={step} step={step} db={db} checks={checks} params={params} back="/setup" next="/setup" label="Save" /> : <Overview db={db} checks={checks} />}
      </Frame>
    );
  }

  // The first time you go in order: any step you've done, or the first one that isn't.
  const now = left[0] ?? "ready";
  const wanted = WIZARD.find((s) => s === asked);
  const step = wanted && WIZARD.indexOf(wanted) <= WIZARD.indexOf(now) ? wanted : now;
  const i = WIZARD.indexOf(step);
  return (
    <Frame top={<Stepper step={step} reach={WIZARD.indexOf(now)} />}>
      {gates}
      <WizardBody key={step} step={step} db={db} checks={checks} params={params} back={i ? at(WIZARD[i - 1]) : null} next={at(WIZARD[i + 1] ?? "ready")} />
    </Frame>
  );
}

/** The page around every part of setup: the logo and where you are on top, the part below. */
function Frame({ top, children }: { top: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="border-b bg-background/60">
        <div className="mx-auto flex min-h-19 w-full max-w-[1400px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-8">
          <p className="flex items-center gap-3 font-heading text-[17px] font-bold">
            <Logo className="size-9" />
            Job Hunt
          </p>
          {top}
        </div>
      </div>
      {children}
    </div>
  );
}

function BackToApp() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      <ArrowLeft className="size-4.5" aria-hidden="true" />
      Back to the app
    </Link>
  );
}

/** The five steps. The ones you've done are links back. */
function Stepper({ step, reach }: { step: WizardStep; reach: number }) {
  const current = WIZARD.indexOf(step);
  return (
    <nav aria-label="Setup steps" className="lg:mx-auto lg:pr-28">
      <ol className="flex items-center gap-2.5">
        {WIZARD.map((s, i) => {
          const now = i === current;
          const done = i < reach && !now;
          const dot = (
            <>
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full text-[13.5px] font-semibold tabular-nums",
                  now ? "bg-brand text-primary-foreground shadow-[0_0_16px_-2px_var(--brand-2)]" : done ? "bg-(--tone-green-bg) text-(--tone-green-fg)" : "border border-input",
                )}
              >
                {done ? <Check className="size-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn("whitespace-nowrap", !now && "max-lg:sr-only")}>
                {WIZARD_LABELS[s]}
                {done && <span className="sr-only">, done</span>}
              </span>
            </>
          );
          const look = cn("flex min-h-11 items-center gap-2.5 rounded-lg text-[14.5px]", now ? "font-semibold" : "font-medium text-muted-foreground");
          return (
            <li key={s} aria-current={now ? "step" : undefined} className="flex items-center gap-2.5">
              {i > 0 && <span aria-hidden="true" className={cn("hidden h-0.5 w-7 rounded-full sm:block", i <= Math.max(current, reach) ? "bg-brand" : "bg-border")} />}
              {!now && i <= reach ? (
                <Link href={at(s)} className={cn(look, "transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none")}>
                  {dot}
                </Link>
              ) : (
                <span className={look}>{dot}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface BodyProps {
  step: WizardStep;
  db: AppDb;
  checks: SetupChecks;
  params: Params;
  back: string | null;
  next: string;
  label?: string;
}

function WizardBody({ step, db, checks, params, back, next, label }: BodyProps) {
  const way = { back, next, label };
  switch (step) {
    case "ai":
      return (
        <AiStep
          {...way}
          now={{ provider: getSetting(db, "taskProviders").fit ?? "claude", model: getSetting(db, "fitModel"), works: checks.ai.ok }}
          apis={getSetting(db, "aiProviders").map((p) => ({ id: p.id, baseUrl: p.baseUrl, keyEnd: p.apiKey ? p.apiKey.slice(-4) : null }))}
          windows={process.platform === "win32"}
        />
      );
    case "resume":
      return <Resume {...way} db={db} checks={checks} params={params} />;
    case "about": {
      const about = aboutOf(db);
      const cv = ownData(db).mine.cv;
      const home = about.home ?? homeFrom(cv.contact.location);
      const languages = about.languages ?? languagesFrom(cv.languages);
      return <AboutStep {...way} home={home} sponsor={about.sponsor ?? null} languages={languages} fromResume={{ home: !about.home && !!home, languages: !about.languages && languages.length > 0 }} no={dealBreakers()} />;
    }
    case "jobs": {
      const prefs = getSetting(db, "jobPrefs");
      const list = setupList(db);
      return (
        <JobsStep
          {...way}
          titles={prefs?.titles ?? []}
          field={prefs?.field ?? ""}
          levels={prefs?.levels ?? []}
          categories={prefs?.categories ?? []}
          places={list.places}
          // On at first: most people want them, and it's one press to say no.
          remote={prefs ? list.remote : true}
          otherLists={getSetting(db, "locationLists").filter((l) => l.active && l.id !== list.id).length}
        />
      );
    }
    case "ready":
      return <ReadyStep name={firstName()} rows={mainRows(db, checks)} back={back!} />;
  }
}

/** Step 2: what to show depends on whether a resume is there, being read, or read. */
function Resume({ db, checks, params, ...way }: Omit<BodyProps, "step">) {
  const latest = latestImport(db);
  const asked = typeof params.import === "string" && /^\d+$/.test(params.import) ? getImport(db, Number(params.import)) : undefined;
  if (params.new) return <ResumeStart key="new" {...way} />;
  if (params.write) return <ResumeCheck key="write" {...way} data={ownData(db)} from={{ kind: "blank" }} name="write" />;
  const imported = asked ?? (checks.profile.ok ? undefined : latest);
  if (!imported) return checks.profile.ok ? <ResumeCheck key="saved" {...way} data={ownData(db)} from={{ kind: "saved" }} name="saved" /> : <ResumeStart key="new" {...way} />;
  const state = importState(db, imported);
  if (state.kind === "ready") return <ResumeCheck key={imported.id} {...way} data={state.data} from={{ kind: "read", source: imported.source, when: ago(imported.createdAt) }} name={`import-${imported.id}`} />;
  return state.kind === "reading" ? (
    <ResumeStart key="reading" {...way} waiting>
      <ImportReading source={imported.source} label={state.label} />
    </ResumeStart>
  ) : (
    <ResumeStart key="failed" {...way}>
      <ImportFailed id={imported.id} error={state.error} />
    </ResumeStart>
  );
}

function firstName(): string {
  try {
    const cv = loadCv();
    return (cv.signAs ?? cv.name).trim().split(/\s+/)[0];
  } catch (err) {
    if (err instanceof ProfileError) return "";
    throw err;
  }
}

const listed = (items: string[], most = 4) => (items.length > most ? `${items.slice(0, most).join(", ")} and ${items.length - most} more` : items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : items.join(""));

/** The four parts the app can't work without, each in a line. */
function mainRows(db: AppDb, checks: SetupChecks): ReadyRow[] {
  const left = stepsLeft(db, checks);
  const provider = getSetting(db, "taskProviders").fit ?? "claude";
  const ai = provider === "claude" ? "Claude" : provider === "codex" ? "ChatGPT, through Codex" : provider === "antigravity" ? "Gemini, through Antigravity" : (getSetting(db, "aiProviders").find((p) => p.id === provider)?.name ?? "An AI you removed");
  const about = aboutOf(db);
  const prefs = getSetting(db, "jobPrefs");
  const list = setupList(db);
  const home = ALL_COUNTRIES.find((c) => c.code === about.home)?.name;
  const visa = { yes: "needs a visa sponsored", some: "needs a visa in some countries", no: "no visa needed" };
  const where = [...list.places.map((p) => (p.kind === "country" ? countryName(p.code) : p.name)), ...(list.remote ? ["remote"] : [])];
  const text: Record<Exclude<WizardStep, "ready">, string> = {
    ai: `${ai}, tested`,
    resume: "Profile and CV saved",
    about: [home && `Lives in ${about.home ? (countryInText(about.home).startsWith("the ") ? `the ${home}` : home) : home}`, about.sponsor && visa[about.sponsor], about.languages?.length && plural(about.languages.length, "language")].filter(Boolean).join(", "),
    jobs: prefs ? [plural(prefs.titles.length, "title"), prefs.levels.length ? listed(prefs.levels.map((l) => LEVEL_NAMES[l].toLowerCase()), 3) : "any level", `in ${listed(where)}`].join(", ") : "",
  };
  return WIZARD.filter((s) => s !== "ready").map((s) => ({ href: at(s), title: WIZARD_LABELS[s], ok: !left.includes(s), about: left.includes(s) ? "This needs you again." : text[s] }));
}

/** Setup once it's done: every part, and what the ones you left would open. */
function Overview({ db, checks }: { db: AppDb; checks: SetupChecks }) {
  // The PDF maker comes with the desktop version and with start.sh: only shown when it's missing.
  const later = OPTIONAL_STEPS.filter((s) => s !== "pdf" || !checks.pdf.ok);
  const rows = later.map((s) => ({ href: at(s), title: SHORT[s], ok: checks[s].ok, about: checks[s].ok ? checks[s].detail : GUIDE[s].opens ? `Opens: ${GUIDE[s].opens.join(". ")}.` : checks[s].detail }));
  return (
    <main className="mx-auto grid w-full max-w-[832px] flex-1 content-start gap-8 px-4 pt-8 pb-12">
      <header className="grid animate-rise gap-1.5">
        <h1 id="step-title" className="text-[28px] leading-tight font-bold tracking-tight sm:text-[33px]">
          Your setup
        </h1>
        <p className="text-[17px] text-muted-foreground">Change any part, or set up what you left for later.</p>
      </header>
      <section aria-labelledby="needed" className="grid gap-3">
        <h2 id="needed" className="text-lg font-semibold">
          What the app needs
        </h2>
        <PartRows rows={mainRows(db, checks)} />
      </section>
      <section aria-labelledby="later" className="grid gap-3">
        <h2 id="later" className="text-lg font-semibold">
          Extra features
        </h2>
        <PartRows rows={rows} />
      </section>
    </main>
  );
}

/** A part you can set up later, on a page of its own: why, how, and its controls. */
function OptionalPage({ step, checks }: { step: OptionalStep; checks: SetupChecks }) {
  const guide = GUIDE[step];
  const { ok } = checks[step];
  return (
    <>
      <main className="mx-auto grid w-full max-w-[832px] flex-1 content-start gap-6 px-4 pt-8 pb-12">
        <header className="grid animate-rise gap-1.5">
          <h1 id="step-title" className="text-[28px] leading-tight font-bold tracking-tight text-balance sm:text-[33px]">
            {guide.title}
          </h1>
          <p className="text-[17px] text-muted-foreground">{guide.why}</p>
        </header>
        {!ok && guide.opens && (
          <p className="flex items-start gap-2.5 text-[15px] text-(--tone-orange-fg)">
            <Lock className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <span>Closed until this is set up: {guide.opens.join(". ")}.</span>
          </p>
        )}
        <Guides guide={guide} open={!ok} />
        {step === "browser" && <BrowserPanel />}
        {step === "email" && (
          <>
            <SendingPanel />
            <GmailPanel />
          </>
        )}
        {step === "auto" && <AutoPanel />}
        {step === "pdf" && <CheckAgain />}
      </main>
      <StepBar back="/setup">
        <DoneButton auto={step === "auto"} done={ok} />
      </StepBar>
    </>
  );
}

/** The numbered steps for what happens outside the app. Folded away once the part works. */
function Guides({ guide, open }: { guide: StepGuide; open: boolean }) {
  if (!guide.guides) return null;
  return (
    <details open={open} className="group rounded-2xl border bg-card [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 rounded-2xl px-5 text-[15px] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        How to set it up
        <span className="ml-auto text-sm font-normal text-muted-foreground group-open:hidden">Show</span>
      </summary>
      <div className="grid gap-6 px-5 pt-1 pb-5">
        {guide.guides.map((g) => (
          <div key={g.title} className="grid content-start gap-3">
            {guide.guides!.length > 1 && <h2 className="font-sans text-[15px] font-semibold">{g.title}</h2>}
            <GuideSteps steps={g.steps} />
          </div>
        ))}
      </div>
    </details>
  );
}
