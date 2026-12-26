"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { FileText, Plus, X } from "lucide-react";
import { useState } from "react";
import { saveAboutStep } from "@/app/setup-actions";
import { CHIP, CHIP_X } from "@/components/profile/editor-bits";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_COUNTRIES } from "@/lib/all-countries";
import { LANGUAGES, type Language } from "@/lib/languages";
import { cn } from "@/lib/utils";
import type { About } from "@/search/about";
import type { SponsorNeed } from "@/search/plan";
import { Pill, Question, StepPage, useKept, useStep } from "./step";

const COUNTRY_ITEMS = ALL_COUNTRIES.map((c) => ({ value: c.code, label: c.name }));
const VISA: { value: SponsorNeed; label: string; hint: string }[] = [
  { value: "yes", label: "Yes, everywhere", hint: "Jobs that say they won't sponsor are left out." },
  { value: "some", label: "In some countries", hint: "Jobs that say they won't sponsor are kept and marked. Say in your notes for the AI where you can already work." },
  { value: "no", label: "No", hint: "What a job says about visas is ignored." },
];
const NO = ["Night shifts", "Office every day", "Lots of travel", "Freelance only"];

export interface AboutProps {
  home: string | null;
  sponsor: SponsorNeed | null;
  languages: About["languages"];
  /** What the answers were taken from your resume for, until you save them. */
  fromResume: { home: boolean; languages: boolean };
  no: string[];
  back: string | null;
  next: string;
  label?: string;
}

function FromResume() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[13px] font-medium text-muted-foreground">
      <FileText className="size-3.5" aria-hidden="true" />
      From your resume
    </span>
  );
}

/** Step 3: what decides whether you can take a job at all. */
export function AboutStep({ back, next, label, fromResume, ...saved }: AboutProps) {
  const [home, setHome] = useKept<string | null>("about.home", saved.home);
  const [sponsor, setSponsor] = useKept<SponsorNeed | null>("about.sponsor", saved.sponsor);
  const [languages, setLanguages] = useKept<About["languages"]>("about.languages", saved.languages);
  const [no, setNo] = useKept<string[]>("about.no", saved.no);
  const step = useStep("about", () => saveAboutStep({ home, sponsor, languages, no }), next);
  const own = no.filter((n) => !NO.includes(n));

  return (
    <StepPage title="A few more things about you" lead="Your answers keep out jobs you can't take." step={step} back={back} label={label}>
      <Question id="about-home" label="Where do you live?" tag={fromResume.home && home === saved.home && <FromResume />} error={step.at("about-home")} hint="Remote jobs open there count too.">
        <Select items={COUNTRY_ITEMS} value={home} onValueChange={(v) => (setHome(v ? String(v) : null), step.clear("about-home"))}>
          <SelectTrigger id="about-home" aria-invalid={!!step.at("about-home") || undefined} className="h-12! w-full rounded-[10px] px-3.5 text-base sm:w-85">
            <SelectValue placeholder="Pick your country" />
          </SelectTrigger>
          <SelectContent>
            {ALL_COUNTRIES.map((c) => (
              <SelectItem key={c.code} value={c.code} className="min-h-9">
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Question>

      <Question group id="about-visa" label="Do you need an employer to sponsor a work visa?" error={step.at("about-visa")} hint={VISA.find((v) => v.value === sponsor)?.hint}>
        <div className="flex flex-wrap gap-2.5">
          {VISA.map((v) => (
            <Pill key={v.value} on={sponsor === v.value} onClick={() => (setSponsor(v.value), step.clear("about-visa"))}>
              {v.label}
            </Pill>
          ))}
        </div>
      </Question>

      <Question group id="about-languages" label="Which languages do you speak?" tag={fromResume.languages && <FromResume />} error={step.at("about-languages")} hint="Jobs that need another language are left out. Press a level to change it.">
        <div className="flex flex-wrap items-center gap-2.5">
          {languages.map((l) => (
            <span key={l.name} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-input pr-1 pl-4 text-[15px]">
              {l.name}
              <button
                type="button"
                onClick={() => setLanguages((all) => all.map((x) => (x.name === l.name ? { ...x, level: x.level === "work" ? "some" : "work" } : x)))}
                aria-label={`${l.name}: ${l.level === "work" ? "you can work in it" : "you speak some"}. Press to change`}
                className="min-h-8 rounded-full bg-primary/15 px-3 text-[13px] font-medium text-primary transition-colors hover:bg-primary/25 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {l.level === "work" ? "can work in it" : "some"}
              </button>
              <button type="button" onClick={() => setLanguages((all) => all.filter((x) => x.name !== l.name))} aria-label={`Remove ${l.name}`} className={CHIP_X}>
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          ))}
          <AddLanguage have={languages.map((l) => l.name)} onAdd={(name) => (setLanguages((all) => [...all, { name, level: "work" }]), step.clear("about-languages"))} />
        </div>
      </Question>

      <Question group id="about-no" label="What makes a job a no?" note="Optional" error={step.at("about-no")}>
        <div className="flex flex-wrap items-center gap-2.5">
          {NO.map((n) => (
            <Pill key={n} on={no.includes(n)} onClick={() => setNo((all) => (all.includes(n) ? all.filter((x) => x !== n) : [...all, n]))}>
              {n}
            </Pill>
          ))}
          {own.map((n) => (
            <span key={n} title={n} className={cn(CHIP, "min-h-11")}>
              <span className="truncate">{n}</span>
              <button type="button" onClick={() => setNo((all) => all.filter((x) => x !== n))} aria-label={`Remove ${n}`} className={CHIP_X}>
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          ))}
          <WriteOwn onAdd={(n) => setNo((all) => (all.includes(n) ? all : [...all, n]))} />
        </div>
      </Question>
    </StepPage>
  );
}

const DASHED = "inline-flex min-h-11 items-center gap-2 rounded-full border border-dashed border-input px-4 text-[15px] font-medium text-primary transition-colors hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";

/** Type to find a language. */
function AddLanguage({ have, onAdd }: { have: Language[]; onAdd: (name: Language) => void }) {
  const [text, setText] = useState("");
  const items = LANGUAGES.filter((l) => !have.includes(l));
  return (
    <Autocomplete.Root
      items={items}
      value={text}
      autoHighlight
      openOnInputClick
      onValueChange={(v, details) => {
        const picked = details.reason === "item-press" ? items.find((l) => l === v) : undefined;
        if (picked) onAdd(picked);
        setText(picked ? "" : v);
      }}
    >
      <Autocomplete.Input aria-label="Add a language" placeholder="+ Add a language" className={cn(DASHED, "w-44 bg-transparent placeholder:text-primary")} />
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="isolate z-50 outline-hidden" sideOffset={6} align="start">
          <Autocomplete.Popup className="max-h-[min(var(--available-height),18rem)] w-60 overflow-y-auto rounded-xl bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
            <Autocomplete.Empty>
              <p className="px-3 py-2 text-sm text-muted-foreground empty:hidden">The app can&apos;t check for that language yet.</p>
            </Autocomplete.Empty>
            <Autocomplete.List>
              {(l: Language) => (
                <Autocomplete.Item key={l} value={l} className="flex min-h-10 cursor-default items-center rounded-lg px-3 text-[15px] outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground">
                  {l}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}

function WriteOwn({ onAdd }: { onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const t = text.replace(/\s+/g, " ").trim();
    if (t) onAdd(t);
    setText("");
    setOpen(false);
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={DASHED}>
        <Plus className="size-4" aria-hidden="true" />
        Write your own
      </button>
    );
  return (
    <Input
      autoFocus
      aria-label="Something else that makes a job a no"
      value={text}
      maxLength={200}
      placeholder="Type it, then press Enter"
      onChange={(e) => setText(e.target.value)}
      onBlur={add}
      onKeyDown={(e) => {
        if (e.key === "Enter") add();
        if (e.key === "Escape") {
          setText("");
          setOpen(false);
        }
      }}
      className="h-11 w-72 rounded-full px-4 text-[15px] md:text-[15px]"
    />
  );
}
