import { AppWindow, ArrowLeft, ArrowRight, Bot, Check, CircleDashed, FileText, Flag, Lock, Mail, MapPin, PenLine, Rocket, Search, Send, ShieldCheck, Sparkles, Timer, UserRound, Workflow, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Notice } from "@/components/bits";
import { GateSync } from "@/components/gates";
import { Logo } from "@/components/logo";
import { ImportBody } from "@/components/profile/import-body";
import { AiPanels, AutoPanel, BrowserPanel, GmailPanel, PlacesPanel, ProfilePanel, SendingPanel, WhatYouWantPanel } from "@/components/settings-panels";
import { CheckAgain, FinishButton, FocusHeading, StepFooter, TestAi } from "@/components/setup/wizard-bits";
import { getDb } from "@/db/client";
import { getSetting } from "@/db/settings";
import { cn } from "@/lib/utils";
import { canFinish, checkSetup, FEATURE_NEEDS, gateFor, type Feature, type SetupChecks } from "@/setup/checks";
import { closedFeatures } from "@/setup/gates";
import { FEATURE_LABELS, GUIDE, isRequired, type StepGuide } from "@/setup/guide";
import { SETUP_STEPS, setupState, type SetupStep } from "@/setup/state";

const ICONS: Record<SetupStep | "finish", LucideIcon> = { welcome: Rocket, ai: Bot, profile: UserRound, search: Search, places: MapPin, browser: AppWindow, email: Mail, pdf: FileText, auto: Timer, finish: Flag };
type Place = SetupStep | "finish";
/** The steps to show. The desktop program brings the PDF maker with it, so that step only shows if it went missing. */
const stepsFor = (checks: SetupChecks): Place[] => [...SETUP_STEPS.filter((s) => s !== "pdf" || !checks.pdf.ok || process.env.JOB_HUNT_DESKTOP !== "1"), "finish"];

export default function SetupPage({ searchParams }: PageProps<"/setup">) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-muted-foreground">Checking your setup…</main>}>
      <Wizard searchParams={searchParams} />
    </Suspense>
  );
}

async function Wizard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const state = setupState(db);
  const checks = await checkSetup(db);
  const missing = canFinish(checks);
  const order = stepsFor(checks);
  const asked = order.find((s) => s === params.step);
  // Without a step: the first required one that isn't done, or the end.
  const step: Place = asked ?? (state.finishedAt ? "finish" : (missing[0] ?? "finish"));
  const index = order.indexOf(step);
  const prev = index > 0 ? order[index - 1] : null;
  const next = order[Math.min(index + 1, order.length - 1)];
  const importId = typeof params.import === "string" ? params.import : null;
  const requiredDone = (["ai", "profile", "places", "search"] as const).filter((s) => checks[s].ok).length;

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <GateSync closed={await closedFeatures(db)} />
      {/* Two soft lights in the brand colours behind everything: decoration only. */}
      <div aria-hidden="true" className="pointer-events-none fixed -top-40 -left-32 size-[34rem] rounded-full bg-(--brand-1)/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none fixed -right-40 -bottom-48 size-[38rem] rounded-full bg-(--brand-2)/15 blur-3xl" />

      <div className="relative mx-auto grid max-w-6xl gap-6 px-4 py-6 md:px-8 lg:grid-cols-[260px_1fr] lg:gap-10 lg:py-10">
        <aside className="lg:sticky lg:top-10 lg:self-start">
          <div className="mb-5 flex items-center gap-2.5">
            <Logo className="size-9" />
            <div>
              <p className="font-heading text-base leading-tight font-bold">Job Hunt</p>
              <p className="text-xs text-muted-foreground">{state.finishedAt ? "Setup · done" : "Setup"}</p>
            </div>
          </div>
          <div className="mb-4 grid gap-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Required</span>
              <span className="tabular-nums">{requiredDone} of 4</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Required steps done" aria-valuemin={0} aria-valuemax={4} aria-valuenow={requiredDone}>
              <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${(requiredDone / 4) * 100}%` }} />
            </div>
          </div>
          <nav aria-label="Setup steps">
            <ol className="flex gap-1.5 overflow-x-auto pb-1 lg:grid lg:overflow-visible">
              {order.map((s, i) => (
                <RailItem key={s} place={s} n={i + 1} current={s === step} ok={s === "finish" ? !!state.finishedAt : checks[s].ok} seen={s !== "finish" && state.seen.includes(s)} />
              ))}
            </ol>
          </nav>
          {state.finishedAt && (
            <Link href="/" className="mt-3 flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to the app
            </Link>
          )}
        </aside>

        <main className="min-w-0">
          <section key={step} aria-labelledby="step-title" className="grid animate-rise gap-6 rounded-2xl bg-card/70 p-5 shadow-[0_0_0_1px_color-mix(in_oklab,var(--foreground)_6%,transparent),0_24px_60px_-30px_var(--brand-1)] backdrop-blur md:p-8">
            <FocusHeading id="step-title" />
            {step === "finish" ? (
              <Finish checks={checks} count={order.length} missing={missing} finished={!!state.finishedAt} />
            ) : (
              <>
                <StepHead step={step} n={index + 1} of={order.length} guide={GUIDE[step]} ok={checks[step].ok} detail={checks[step].detail} />
                <StepBody step={step} checks={checks} importId={importId} />
                {!isRequired(step) && GUIDE[step].skip && !checks[step].ok && <SkipBox items={GUIDE[step].skip!} />}
                <StepFooter
                  step={step}
                  prev={prev}
                  next={next}
                  ok={step === "welcome" || checks[step].ok}
                  required={isRequired(step)}
                  confirm={step === "search" || step === "places" || step === "auto" ? step : undefined}
                  blocked={blockedReason(step, checks)}
                />
              </>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

/** Why a required step can't go on yet, in a few words; null when it can. A step you confirm only needs something to confirm. */
function blockedReason(step: SetupStep, checks: SetupChecks): string | null {
  if (step === "search") return checks.search.detail === "There's nothing to search for yet." ? checks.search.detail : null;
  if (step === "places") return checks.places.detail === "Add at least one place, or remote." ? checks.places.detail : null;
  if (step === "auto" || step === "welcome") return null;
  return checks[step].ok ? null : checks[step].detail;
}

function RailItem({ place, n, current, ok, seen }: { place: Place; n: number; current: boolean; ok: boolean; seen: boolean }) {
  const Icon = ICONS[place];
  const required = place !== "finish" && isRequired(place);
  const label = place === "finish" ? "Finish" : GUIDE[place].short;
  const state = ok ? "done" : seen && !required ? "skipped" : "todo";
  return (
    <li className="shrink-0">
      <Link
        href={`/setup?step=${place}`}
        aria-current={current ? "step" : undefined}
        className={cn(
          "group flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
          current ? "bg-(--brand-1)/12 ring-1 ring-(--brand-1)/30" : "hover:bg-muted/50",
        )}
      >
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg transition-shadow",
            state === "done" ? "bg-(--tone-green-bg) text-(--tone-green-fg)" : current ? "bg-brand text-primary-foreground shadow-[0_0_18px_-4px_var(--brand-2)]" : "bg-muted text-muted-foreground",
          )}
        >
          {state === "done" ? <Check className="size-4" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
        </span>
        <span className="grid leading-tight">
          <span className={cn("font-medium", current ? "text-foreground" : "text-foreground/85")}>
            <span className="sr-only">Step {n}: </span>
            {label}
          </span>
          <span className="hidden text-[11px] text-muted-foreground lg:block">{state === "done" ? "Done" : state === "skipped" ? "Skipped: some features closed" : required ? "Required" : place === "finish" ? "Open the app" : "Optional"}</span>
        </span>
      </Link>
    </li>
  );
}

function StepHead({ step, n, of, guide, ok, detail }: { step: SetupStep; n: number; of: number; guide: StepGuide; ok: boolean; detail: string }) {
  const Icon = ICONS[step];
  const required = isRequired(step);
  return (
    <header className="grid gap-3">
      <p className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        <span>
          Step {n} of {of}
        </span>
        <span aria-hidden="true">·</span>
        <span className={required ? "text-(--brand-3)" : undefined}>{required ? "Required" : "Optional"}</span>
      </p>
      <div className="flex items-start gap-4">
        <span className="hidden size-12 shrink-0 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-[0_0_30px_-6px_var(--brand-2)] sm:grid">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <div className="grid gap-2">
          <h1 id="step-title" tabIndex={-1} className="font-heading text-2xl leading-tight font-semibold text-balance outline-none md:text-3xl">
            {guide.title}
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{guide.why}</p>
        </div>
      </div>
      {step !== "welcome" && (
        <p className={cn("flex items-center gap-2 text-sm", ok ? "text-(--tone-green-fg)" : "text-muted-foreground")}>
          {ok ? <Check className="size-4" aria-hidden="true" /> : <CircleDashed className="size-4" aria-hidden="true" />}
          {detail}
        </p>
      )}
    </header>
  );
}

/** The numbered steps for what happens outside the app. Folded away once the step works. */
function Guides({ guide, open }: { guide: StepGuide; open: boolean }) {
  if (!guide.guides) return null;
  return (
    <details open={open} className="group rounded-xl bg-muted/25 ring-1 ring-foreground/5 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Workflow className="size-4 text-(--brand-3)" aria-hidden="true" />
        Step by step
        <span className="ml-auto text-xs text-muted-foreground group-open:hidden">Show</span>
      </summary>
      <div className="grid gap-5 px-4 pt-1 pb-4 md:grid-cols-2">
        {guide.guides.map((g) => (
          <div key={g.title} className="grid content-start gap-2.5">
            <p className="text-sm font-semibold">{g.title}</p>
            <ol className="grid gap-2.5">
              {g.steps.map((s, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-(--brand-1)/15 text-xs font-semibold text-(--brand-1) tabular-nums">{i + 1}</span>
                  <span className="grid min-w-0 gap-1.5 pt-0.5">
                    <span>{s.text}</span>
                    {s.code && <code className="block overflow-x-auto rounded-md bg-background/70 px-2.5 py-1.5 font-mono text-xs whitespace-pre ring-1 ring-foreground/5">{s.code}</code>}
                    {s.link && (
                      <a href={s.link.href} target="_blank" rel="noopener noreferrer" className="w-fit text-xs font-medium text-primary hover:underline">
                        {s.link.label} ↗
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </details>
  );
}

function SkipBox({ items }: { items: string[] }) {
  return (
    <div className="grid gap-2 rounded-xl border border-dashed border-(--tone-orange-fg)/35 bg-(--tone-orange-bg)/30 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-(--tone-orange-fg)">
        <Lock className="size-4" aria-hidden="true" />
        If you skip this, these stay closed until you set it up
      </p>
      <ul className="grid gap-1 pl-6 text-sm text-foreground/85">
        {items.map((it) => (
          <li key={it} className="list-disc">
            {it}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Everything else works. You can come back here, or to Settings, any time.</p>
    </div>
  );
}

function StepBody({ step, checks, importId }: { step: SetupStep; checks: SetupChecks; importId: string | null }) {
  const guide = GUIDE[step];
  const open = !checks[step].ok;
  switch (step) {
    case "welcome":
      return <Welcome />;
    case "ai": {
      const db = getDb();
      const provider = getSetting(db, "taskProviders").fit ?? "claude";
      const name = provider === "claude" ? "Claude Code" : provider === "codex" ? "Codex" : (getSetting(db, "aiProviders").find((p) => p.id === provider)?.name ?? provider);
      return (
        <>
          <div className="grid gap-3 rounded-xl bg-(--brand-1)/8 p-4 ring-1 ring-(--brand-1)/20">
            <p className="text-sm">
              The fit check uses <b>{name}</b> ({getSetting(db, "fitModel")}). One small question shows whether it answers.
            </p>
            <TestAi provider={provider} model={getSetting(db, "fitModel")} label={name} />
          </div>
          <Guides guide={guide} open={open} />
          <AiPanels />
        </>
      );
    }
    case "profile":
      return importId ? (
        <ImportBody id={importId} backHref="/setup?step=profile" header={(title, description) => <Notice tone="blue">{`${title}: ${description}`}</Notice>} />
      ) : (
        <ProfilePanel reviewBase="/setup?step=profile&import=" showOk={false} />
      );
    case "search":
      return <WhatYouWantPanel />;
    case "places":
      return <PlacesPanel />;
    case "browser":
      return (
        <>
          <Guides guide={guide} open={open} />
          <BrowserPanel />
        </>
      );
    case "email":
      return (
        <>
          <Guides guide={guide} open={open} />
          <SendingPanel />
          <GmailPanel />
        </>
      );
    case "pdf":
      return (
        <>
          <Guides guide={guide} open={open} />
          <div>
            <CheckAgain />
          </div>
        </>
      );
    case "auto":
      return <AutoPanel />;
  }
}

const FLOW: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Search, title: "Collects", text: "Jobs from freehire, and LinkedIn if you switch it on, in the places you choose." },
  { icon: Sparkles, title: "Scores", text: "Each job against your profile: skills, level and what you want." },
  { icon: PenLine, title: "Drafts", text: "A tailored CV and cover letter for the best ones, checked for invented facts." },
  { icon: AppWindow, title: "Fills", text: "Application forms in your browser, stopping before Submit." },
  { icon: Send, title: "Follows up", text: "People to write to, and messages for you to read and send." },
];

function Welcome(): ReactNode {
  return (
    <div className="grid gap-5">
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {FLOW.map((f, i) => (
          <li key={f.title} className="grid animate-rise content-start gap-2 rounded-xl bg-muted/30 p-4 ring-1 ring-foreground/5" style={{ animationDelay: `${i * 60}ms` }}>
            <span className="grid size-9 place-items-center rounded-lg bg-(--brand-1)/15 text-(--brand-1)">
              <f.icon className="size-4.5" aria-hidden="true" />
            </span>
            <p className="font-heading font-semibold">
              <span className="text-muted-foreground tabular-nums">{i + 1}.</span> {f.title}
            </p>
            <p className="text-sm text-muted-foreground">{f.text}</p>
          </li>
        ))}
      </ol>
      <div className="flex items-start gap-3 rounded-xl bg-(--tone-green-bg)/40 p-4 ring-1 ring-(--tone-green-fg)/20">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-(--tone-green-fg)" aria-hidden="true" />
        <p className="text-sm">
          <b>Nothing goes out without you.</b> The app never presses Submit, never sends an email you didn&apos;t confirm, and keeps your files on this computer. Four steps are required: your AI, you, what you want and where. The others are optional, and the app closes only the features that need them.
        </p>
      </div>
    </div>
  );
}

function Finish({ checks, count, missing, finished }: { checks: SetupChecks; count: number; missing: SetupStep[]; finished: boolean }) {
  const closed = (Object.keys(FEATURE_NEEDS) as Feature[]).filter((f) => !gateFor(f, checks, getDb()).open);
  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Step {count} of {count}
        </p>
        <h1 id="step-title" tabIndex={-1} className="font-heading text-2xl leading-tight font-semibold text-balance outline-none md:text-3xl">
          {finished ? "Setup is done" : missing.length ? "Almost there" : "Ready when you are"}
        </h1>
        <p className="text-[15px] text-muted-foreground">{missing.length ? "A few required steps still need you." : "Here's what works. Anything closed opens as soon as you set it up, here or in Settings."}</p>
      </header>
      <ul className="grid gap-2 sm:grid-cols-2">
        {SETUP_STEPS.filter((s) => s !== "welcome").map((s) => (
          <li key={s}>
            <Link href={`/setup?step=${s}`} className="flex min-h-11 items-center gap-3 rounded-xl bg-muted/30 px-3 py-2.5 text-sm ring-1 ring-foreground/5 transition-colors hover:bg-muted/50">
              {checks[s].ok ? <Check className="size-4 text-(--tone-green-fg)" aria-hidden="true" /> : <CircleDashed className="size-4 text-muted-foreground" aria-hidden="true" />}
              <span className="font-medium">{GUIDE[s].short}</span>
              <span className="ml-auto text-xs text-muted-foreground">{checks[s].ok ? "Works" : isRequired(s) ? "Required" : "Skipped"}</span>
            </Link>
          </li>
        ))}
      </ul>
      {closed.length > 0 && (
        <div className="grid gap-2 rounded-xl border border-dashed border-foreground/15 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
            Closed for now
          </p>
          <ul className="flex flex-wrap gap-2">
            {closed.map((f) => (
              <li key={f}>
                <Link
                  href={`/setup?step=${gateFor(f, checks, getDb()).needs[0].step}`}
                  className="flex min-h-9 items-center gap-1.5 rounded-full border border-dashed border-foreground/15 px-3 text-sm text-muted-foreground transition-colors hover:border-(--brand-1)/50 hover:text-foreground"
                >
                  {FEATURE_LABELS[f]}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {finished ? (
        <Link href="/" className="w-fit text-sm font-medium text-primary hover:underline">
          Back to the app
        </Link>
      ) : (
        <FinishButton ready={missing.length === 0} />
      )}
    </div>
  );
}
