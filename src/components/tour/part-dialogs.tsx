"use client";

/**
 * "Set it up now" on a tour stop: the browser that fills forms, email, or the work the app may do by itself, in a
 * dialog over the page. Each saves with the same actions as Settings. "Finish later" leaves it as it is.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { AppWindow, ArrowRight, ChevronDown, CircleCheck, ExternalLink, Loader2, Mail, MailSearch, RefreshCw, Send, Timer, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { openApplyBrowser } from "@/app/actions";
import { saveApplyBrowser } from "@/app/browser-actions";
import { saveMailSender } from "@/app/mail-actions";
import { saveAutoChoice } from "@/app/tour-actions";
import { Notice } from "@/components/bits";
import { ConnectGmailButton } from "@/components/gmail-buttons";
import { GuideSteps } from "@/components/setup/guide-steps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { GUIDE } from "@/setup/guide";
import type { AutoChoice, TourFacts } from "@/setup/tour";

/** The tour's buttons: 44 pixels tall, like the setup's. */
export const TOUR_BUTTON = "h-11 gap-2 rounded-[10px] px-4 text-[15px] font-semibold";

export interface PartProps {
  facts: TourFacts;
  /** Leaves it as it is and goes on. */
  onLater: () => void;
  /** Goes on once it's saved. */
  onDone: () => void;
}

interface Said {
  ok: boolean;
  text: string;
}

function SaidLine({ said }: { said: Said | null }) {
  return (
    <p role="status" className={cn("mt-4 text-sm empty:hidden", said?.ok ? "text-(--tone-green-fg)" : "text-(--tone-red-fg)")}>
      {said?.text}
    </p>
  );
}

function Frame({ icon: Icon, title, lead, children, footer }: { icon: LucideIcon; title: string; lead: string; children: ReactNode; footer: ReactNode }) {
  return (
    <>
      <div className="flex items-start gap-3.5 px-6 pt-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          <Icon className="size-5.5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <DialogPrimitive.Title className="font-heading text-2xl leading-tight font-bold">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1 text-[15px] text-muted-foreground">{lead}</DialogPrimitive.Description>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-6">{children}</div>
      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t bg-muted/40 px-6 py-4">{footer}</div>
    </>
  );
}

function Footer({ onLater, onSave, pending, canSave = true }: { onLater: () => void; onSave: () => void; pending: boolean; canSave?: boolean }) {
  return (
    <>
      <Button variant="outline" className={TOUR_BUTTON} disabled={pending} onClick={onLater}>
        Finish later
      </Button>
      {canSave && (
        <Button className={TOUR_BUTTON} disabled={pending} onClick={onSave}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save and go on
          {!pending && <ArrowRight aria-hidden="true" />}
        </Button>
      )}
    </>
  );
}

/** "Pick a browser for forms": one of the browsers found here, and its window to sign in to job sites. */
export function BrowserPart({ facts, onLater, onDone }: PartProps) {
  const { found } = facts.browser;
  const [picked, setPick] = useState<TourFacts["browser"]["pick"]>(null);
  // Until you pick one, the app's own choice: also for a browser that "Look again" just found.
  const pick = picked ?? facts.browser.pick;
  const [said, setSaid] = useState<Said | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const choose = async () => (pick ? saveApplyBrowser({ choice: pick, path: null }) : "Pick a browser.");
  const save = () =>
    start(async () => {
      const problem = await choose();
      if (problem) setSaid({ ok: false, text: problem });
      else onDone();
    });
  const openWindow = () =>
    start(async () => {
      const problem = (await choose()) ?? (await openApplyBrowser());
      setSaid(problem ? { ok: false, text: problem } : { ok: true, text: "It's open. Sign in there, then come back here." });
    });

  return (
    <Frame icon={AppWindow} title="Pick a browser for forms" lead="The app gets its own window in it, apart from your everyday browsing." footer={<Footer onLater={onLater} onSave={save} pending={pending} canSave={found.length > 0} />}>
      {found.length ? (
        <>
          <div role="radiogroup" aria-label="Browser for forms" className="grid gap-2.5">
            {found.map((b) => (
              <label
                key={b.id}
                className="flex min-h-14 cursor-pointer items-center gap-3.5 rounded-xl border border-input px-4 py-3 transition-colors hover:bg-muted/40 has-checked:border-primary has-checked:bg-primary/10 has-checked:ring-1 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
              >
                <input ref={b.id === pick ? first : undefined} type="radio" name="tour-browser" value={b.id} checked={pick === b.id} onChange={() => setPick(b.id)} className="peer sr-only" />
                <span aria-hidden="true" className="size-5 shrink-0 rounded-full border-[1.5px] border-input transition-[border-width] peer-checked:border-[6px] peer-checked:border-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{b.name}</span>
                  <span className="block text-sm text-muted-foreground">Found on this computer{b.byDefault ? ", your default browser" : ""}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-5">
            <p className="min-w-0 flex-[1_1_14rem] text-[15px]">
              Sign in to the job sites you use, once. <span className="text-muted-foreground">You can also do this later.</span>
            </p>
            <Button variant="outline" className={TOUR_BUTTON} disabled={pending || !pick} onClick={openWindow}>
              <ExternalLink aria-hidden="true" />
              Open that window
            </Button>
          </div>
        </>
      ) : (
        <div className="grid justify-items-start gap-4">
          <Notice tone="orange">No browser that can fill forms is installed. Install Brave, Chrome or Edge, then press Look again. Firefox can&apos;t be used.</Notice>
          <Button variant="outline" className={TOUR_BUTTON} onClick={() => router.refresh()}>
            <RefreshCw aria-hidden="true" />
            Look again
          </Button>
        </div>
      )}
      <SaidLine said={said} />
    </Frame>
  );
}

function Done({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2 text-[15px] text-(--tone-green-fg)">
      <CircleCheck className="mt-0.5 size-4.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** "Connect your email": sending with a Gmail app password, and reading Gmail for replies. Either, both or neither. */
export function EmailPart({ facts, onLater, onDone }: PartProps) {
  const { sending, reading, client, clientFile, name } = facts.email;
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [said, setSaid] = useState<Said | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const [twoStep, appPassword] = GUIDE.email.guides![0].steps;
  const typed = address.trim() !== "" || password !== "";

  // Logs in to Gmail with them (nothing is sent) and keeps them when that works.
  const check = async () => {
    const problem = await saveMailSender({ provider: "gmail", address, name: name || address, password });
    setSaid(problem ? { ok: false, text: problem } : { ok: true, text: "It works: the app can send from this address." });
    if (!problem) {
      setAddress("");
      setPassword("");
    }
    return !problem;
  };
  const save = () =>
    start(async () => {
      if (typed) {
        if (await check()) onDone();
      } else if (sending || reading) onDone();
      else setSaid({ ok: false, text: "Fill in your address and app password, or press Finish later." });
    });

  return (
    <Frame icon={Mail} title="Connect your email" lead="Do one, both, or neither." footer={<Footer onLater={onLater} onSave={save} pending={pending} />}>
      <section aria-labelledby="tour-send" className={cn("rounded-xl border px-4.5 py-4", !sending && "border-primary/70")}>
        <div className="flex items-start gap-3">
          <Send className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <h3 id="tour-send" className="font-sans text-[15px] font-semibold">
              Send emails from the app
            </h3>
            <p className="text-sm text-muted-foreground">You confirm each one before it goes.</p>
          </div>
        </div>
        {sending ? (
          <Done>Emails go out from {sending}. Change it in Settings, Email.</Done>
        ) : (
          <ol className="mt-4 grid gap-3 text-[15px]">
            {[
              { text: "Turn on 2-Step Verification in Google.", href: twoStep.link!.href },
              { text: "Make an app password named Job Hunt.", href: appPassword.link!.href },
            ].map((s, i) => (
              <li key={s.text} className="flex gap-3">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold">
                  {i + 1}
                </span>
                <span className="pt-0.5">
                  {s.text}{" "}
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                    Open it ↗
                  </a>
                </span>
              </li>
            ))}
            <li className="flex gap-3">
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold">
                3
              </span>
              <div className="grid min-w-0 flex-1 gap-2.5 pt-0.5">
                <span>Paste it here with your address.</span>
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="grid min-w-0 flex-[1_1_11rem] gap-1.5">
                    <Label htmlFor="tour-address" className="text-xs text-muted-foreground">
                      Your Gmail address
                    </Label>
                    <Input ref={first} id="tour-address" type="email" autoComplete="email" placeholder="dana@example.com" value={address} onChange={(e) => (setAddress(e.target.value), setSaid(null))} className="h-11" />
                  </div>
                  <div className="grid min-w-0 flex-[1_1_11rem] gap-1.5">
                    <Label htmlFor="tour-password" className="text-xs text-muted-foreground">
                      App password
                    </Label>
                    <Input id="tour-password" type="password" autoComplete="off" value={password} onChange={(e) => (setPassword(e.target.value), setSaid(null))} className="h-11" />
                  </div>
                  <Button variant="outline" className={TOUR_BUTTON} disabled={pending || !address.trim() || !password} onClick={() => start(async () => void (await check()))}>
                    Check
                  </Button>
                </div>
              </div>
            </li>
          </ol>
        )}
      </section>
      <details className="group mt-3 rounded-xl border [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex min-h-14 cursor-pointer items-start gap-3 rounded-xl px-4.5 py-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <MailSearch className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Spot replies in Gmail</span>
            <span className="block text-sm text-muted-foreground">The app can read, never change. Takes about 10 minutes, once.</span>
          </span>
          <ChevronDown className="mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-4 px-4.5 pb-5">
          {reading ? (
            <Done>Replies are spotted in {reading}.</Done>
          ) : (
            <>
              <GuideSteps steps={GUIDE.email.guides![1].steps} />
              <p className="text-sm text-muted-foreground">
                The file goes here: <code className="break-all">{clientFile}</code>
              </p>
              {client ? (
                <ConnectGmailButton again={false} />
              ) : (
                <div>
                  <Button variant="outline" className={TOUR_BUTTON} onClick={() => router.refresh()}>
                    <RefreshCw aria-hidden="true" />
                    The file is there: look again
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </details>
      <SaidLine said={said} />
    </Frame>
  );
}

const EVERY = [
  { value: "3", label: "Every 3 hours" },
  { value: "6", label: "Every 6 hours" },
  { value: "12", label: "Every 12 hours" },
  { value: "24", label: "Once a day" },
];

const capital = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** "What may the app do by itself?": the four kinds of work, each with its switch, saved together. */
export function AutoPart({ facts, onLater, onDone }: PartProps) {
  const { closed } = facts.auto;
  const [v, setV] = useState<AutoChoice>(facts.auto.choice);
  const [pending, start] = useTransition();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const every = EVERY.some((o) => o.value === String(v.collectEveryHours)) ? EVERY : [...EVERY, { value: String(v.collectEveryHours), label: `Every ${v.collectEveryHours} hours` }];
  const rows: { key: "collect" | "freshness" | "fit" | "draft"; title: string; cost: string; closed?: string }[] = [
    { key: "collect", title: "Look for new jobs", cost: "Free" },
    { key: "freshness", title: "Remove jobs that closed", cost: "Free, once a day" },
    { key: "fit", title: "Score new jobs", cost: "About $0.01 a job", closed: closed.fit },
    { key: "draft", title: "Write drafts for the best ones", cost: `${capital(facts.auto.draftCost)} a draft, up to ${facts.auto.draftsPerDay} a day`, closed: closed.draft },
  ];
  const save = () =>
    start(async () => {
      await saveAutoChoice({ ...v, fit: v.fit && !closed.fit, draft: v.draft && !closed.draft });
      onDone();
    });

  return (
    <Frame icon={Timer} title="What may the app do by itself?" lead="It works while the app is open. You can change this any time." footer={<Footer onLater={onLater} onSave={save} pending={pending} />}>
      <ul>
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t py-3.5 first:border-t-0 first:pt-0">
            <div className="min-w-0 flex-[1_1_12rem]">
              <Label htmlFor={`tour-auto-${r.key}`} className="text-[15px] font-semibold">
                {r.title}
              </Label>
              <p id={`tour-auto-${r.key}-note`} className="text-sm text-muted-foreground">
                {r.closed ? `Closed for now, needs ${r.closed}.` : r.cost}
              </p>
            </div>
            {r.key === "collect" && (
              <Select items={every} value={String(v.collectEveryHours)} onValueChange={(x) => x && setV({ ...v, collectEveryHours: Number(x) })} disabled={!v.collect}>
                <SelectTrigger aria-label="How often" className="h-10 w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {every.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Switch
              ref={i === 0 ? first : undefined}
              id={`tour-auto-${r.key}`}
              aria-describedby={`tour-auto-${r.key}-note`}
              checked={v[r.key] && !r.closed}
              disabled={!!r.closed}
              onCheckedChange={(on) => setV({ ...v, [r.key]: on })}
            />
          </li>
        ))}
      </ul>
    </Frame>
  );
}
