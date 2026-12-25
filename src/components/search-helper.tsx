"use client";

import { ChevronDown, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { useState, useTransition } from "react";
import { saveSearchPlan, suggestSearchPlan } from "@/app/search-actions";
import { ChipsInput } from "@/components/profile/editor-bits";
import { SaveRow, useSave } from "@/components/settings-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ALL_COUNTRIES } from "@/lib/all-countries";
import { LANGUAGES, WRITABLE, type Language } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { freehireSearchesFor, keywordsProblem, linkedinKeywordsFor, MAX_TITLES, type JobPrefs, type SponsorNeed } from "@/search/plan";
import { categoryLabel, FREEHIRE_CATEGORIES, SENIORITIES, SENIORITY_LABELS, type FreehireCategory, type Seniority } from "@/sources/freehire-vocab";

const brandButton = "bg-brand font-semibold text-primary-foreground shadow-[0_0_22px_-6px_var(--brand-2)] transition-[filter,box-shadow,transform] hover:bg-brand hover:brightness-110 hover:shadow-[0_0_28px_-4px_var(--brand-2)] active:translate-y-px";

/** A pressable chip: on shows the brand ring. */
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "min-h-9 rounded-full border px-3.5 text-sm transition-[background-color,border-color,box-shadow,color] duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        on ? "border-(--brand-2)/70 bg-(--brand-2)/15 text-foreground shadow-[0_0_16px_-6px_var(--brand-2)]" : "border-border bg-muted/30 text-muted-foreground hover:border-(--brand-2)/40 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

const SPONSOR_LABELS: Record<SponsorNeed, string> = { yes: "Yes, everywhere I search", some: "In some of the countries", no: "No" };
const SPONSOR_HINTS: Record<SponsorNeed, string> = {
  yes: "Jobs that say they won't sponsor are dropped, and employers allowed to sponsor score higher.",
  some: "Jobs that say they won't sponsor are kept and marked. Say in your profile which countries you can already work in.",
  no: "What a posting says about visas is ignored, and nothing the app writes mentions them.",
};
const COUNTRY_ITEMS = ALL_COUNTRIES.map((c) => ({ value: c.code, label: c.name }));

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export interface SearchHelperProps {
  prefs: JobPrefs | null;
  keywords: string;
  /** Whether collects search LinkedIn (Settings, Search). */
  linkedInOn: boolean;
  remote: boolean;
  countries: string[];
  /** Why the AI helper can't run yet (no profile, no AI), or null. */
  aiBlocked: string | null;
}

/** What you want: field, titles and levels, the AI helper, and the searches they make, saved together. */
export function SearchHelper({ prefs, keywords: savedKeywords, linkedInOn, remote, countries, aiBlocked }: SearchHelperProps) {
  const [field, setField] = useState(prefs?.field ?? "");
  const [titles, setTitles] = useState<string[]>(prefs?.titles ?? []);
  const [levels, setLevels] = useState<Seniority[]>(prefs?.levels ?? []);
  const [categories, setCategories] = useState<FreehireCategory[]>(prefs?.categories ?? []);
  const [background, setBackground] = useState(prefs?.background ?? "");
  const [sponsor, setSponsor] = useState<SponsorNeed | null>(prefs?.sponsor ?? null);
  const [home, setHome] = useState<string | null>(prefs?.home ?? null);
  const [languages, setLanguages] = useState<JobPrefs["languages"]>(prefs?.languages ?? []);
  const [writeIn, setWriteIn] = useState<NonNullable<JobPrefs["writeIn"]>>(prefs?.writeIn ?? "posting");
  const writable = languages.filter((l) => l.level === "work" && l.name !== "English" && Object.values(WRITABLE).includes(l.name)).map((l) => l.name);
  const [showCategories, setShowCategories] = useState(false);
  // Keywords follow your titles until you write your own.
  const [auto, setAuto] = useState(prefs ? linkedinKeywordsFor(prefs) === savedKeywords : true);
  const [ownKeywords, setOwnKeywords] = useState(savedKeywords);
  const [note, setNote] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [asking, startAsk] = useTransition();
  const save = useSave();

  const keywords = auto ? (titles.length ? linkedinKeywordsFor({ titles, levels }) : "") : ownKeywords;
  const searches = titles.length ? freehireSearchesFor({ titles, levels, categories }, { on: remote, countries: home ? [...countries, home] : countries }) : [];
  const tooMany = titles.length > MAX_TITLES;

  const ask = () =>
    startAsk(async () => {
      setAiError(null);
      setNote(null);
      const r = await suggestSearchPlan({ field, titles: titles.slice(0, MAX_TITLES), levels });
      if ("error" in r) return setAiError(r.error);
      setField(r.answer.field.slice(0, 80));
      setTitles(r.answer.titles);
      setLevels(r.answer.levels);
      setCategories(r.answer.categories);
      setBackground(r.answer.background);
      if (r.answer.languages.length) setLanguages(r.answer.languages);
      // What your files don't say stays as you had it: the app never guesses a visa answer.
      if (r.answer.home) setHome(r.answer.home);
      if (r.answer.sponsor) setSponsor(r.answer.sponsor);
      setAuto(true);
      setNote(r.answer.note);
    });

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.run(async () => {
          const problem = await saveSearchPlan({ prefs: { field, titles, levels, categories, background, sponsor, home: home ?? "", languages, writeIn }, keywords });
          if (problem) save.setError(problem);
          return !problem;
        });
      }}
    >
      <div className="grid gap-3 rounded-xl border border-(--brand-2)/25 bg-(--brand-2)/5 p-4">
        <p className="text-sm">
          <span className="font-medium">Not sure what to write?</span>
          <span className="text-muted-foreground"> The AI reads your resume and places, and suggests job titles as postings write them, plus the levels that fit you and the answers about you below. You can change all of it.</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="lg" onClick={ask} disabled={asking || !!aiBlocked} className={brandButton}>
            {asking ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {asking ? "Reading your resume…" : titles.length ? "Ask the AI again" : "Suggest from my resume"}
          </Button>
          <span className="text-xs text-muted-foreground">{aiBlocked ?? "One short AI request."}</span>
        </div>
        <p role="status" className="text-sm empty:hidden">
          {note && <span className="animate-in fade-in">{note}</span>}
          {aiError && <span className="text-(--tone-red-fg)">{aiError}</span>}
        </p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="job-field">Your field</Label>
        <Input id="job-field" value={field} maxLength={80} onChange={(e) => setField(e.target.value)} placeholder="Nursing, marketing, accounting, backend development…" />
        <p className="text-xs text-muted-foreground">In a few words. Every AI request and the fit check use it.</p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="job-titles">Job titles</Label>
        <ChipsInput id="job-titles" values={titles} onChange={setTitles} placeholder="Type a title, press Enter" invalid={tooMany} describedBy="job-titles-hint" />
        <p id="job-titles-hint" className={cn("text-xs", tooMany ? "text-(--tone-red-fg)" : "text-muted-foreground")}>
          {tooMany ? `Keep ${MAX_TITLES} at most: remove ${titles.length - MAX_TITLES}.` : `As postings write them, without "junior" or "senior": levels say that. Up to ${MAX_TITLES}.`}
        </p>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Levels</legend>
        <div className="flex flex-wrap gap-2">
          {SENIORITIES.map((s) => (
            <Chip key={s} on={levels.includes(s)} onClick={() => setLevels((l) => toggle(l, s))}>
              {SENIORITY_LABELS[s]}
            </Chip>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{levels.length ? "Jobs at these levels. Many postings state no level: Settings, Search can bring those too." : "None picked: every level."}</p>
      </fieldset>

      <div className="grid gap-2">
        <button type="button" aria-expanded={showCategories} onClick={() => setShowCategories((v) => !v)} className="flex w-fit items-center gap-1.5 rounded-md text-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <ChevronDown className={cn("size-4 transition-transform duration-200", showCategories && "rotate-180")} aria-hidden="true" />
          Job board categories (optional){categories.length ? `: ${categories.map(categoryLabel).join(", ")}` : ""}
        </button>
        {showCategories && (
          <div className="grid gap-2 animate-in fade-in">
            <p className="text-xs text-muted-foreground">freehire also sorts jobs into categories. Picking a few finds jobs whose title says it differently. Up to 4.</p>
            <div className="flex flex-wrap gap-1.5">
              {FREEHIRE_CATEGORIES.map((c) => (
                <Chip key={c} on={categories.includes(c)} onClick={() => setCategories((l) => (l.includes(c) || l.length < 4 ? toggle(l, c) : l))}>
                  {categoryLabel(c)}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>

      <fieldset className="grid gap-5 rounded-xl border bg-muted/20 p-4">
        <legend className="px-1.5 text-sm font-medium">About you</legend>
        <p className="-mt-2 text-xs text-muted-foreground">The free checks and the AI judge jobs with these, so a wrong answer hides good jobs.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="job-background">Your experience, in one line</Label>
          <Input id="job-background" value={background} maxLength={200} onChange={(e) => setBackground(e.target.value)} placeholder="a nurse with four years on surgical wards" aria-describedby="job-background-hint" />
          <p id="job-background-hint" className="text-xs text-muted-foreground">
            Start with &quot;a&quot; or &quot;an&quot;. Levels are scored against it.
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="job-home">Where you live</Label>
          <Select items={COUNTRY_ITEMS} value={home} onValueChange={(v) => setHome(v ? String(v) : null)}>
            <SelectTrigger id="job-home" className="w-full sm:w-72">
              <SelectValue placeholder="Pick your country" />
            </SelectTrigger>
            <SelectContent>
              {ALL_COUNTRIES.map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Remote jobs open there count, even when it isn&apos;t one of your places.</p>
        </div>
        <div role="group" aria-labelledby="job-sponsor" className="grid gap-2">
          <p id="job-sponsor" className="text-sm font-medium">
            Do you need an employer to sponsor a work visa?
          </p>
          <div className="flex flex-wrap gap-2">
            {(["yes", "some", "no"] as const).map((s) => (
              <Chip key={s} on={sponsor === s} onClick={() => setSponsor(s)}>
                {SPONSOR_LABELS[s]}
              </Chip>
            ))}
          </div>
          {sponsor && <p className="text-xs text-muted-foreground">{SPONSOR_HINTS[sponsor]}</p>}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="job-language">Languages you speak</Label>
          {languages.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {languages.map((l) => (
                <li key={l.name} className="flex items-center gap-1 rounded-full border bg-background/40 py-1 pr-1 pl-3.5 text-sm">
                  <span>{l.name}</span>
                  <button
                    type="button"
                    onClick={() => setLanguages((all) => all.map((x) => (x.name === l.name ? { ...x, level: x.level === "work" ? "some" : "work" } : x)))}
                    aria-label={`${l.name}: ${l.level === "work" ? "good enough to work in" : "some"}. Press to change`}
                    className="min-h-7 rounded-full bg-muted px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {l.level === "work" ? "can work in it" : "some"}
                  </button>
                  <button type="button" onClick={() => setLanguages((all) => all.filter((x) => x.name !== l.name))} aria-label={`Remove ${l.name}`} className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Select value={null} onValueChange={(v) => v && setLanguages((all) => [...all, { name: String(v) as Language, level: "work" }])}>
            <SelectTrigger id="job-language" className="w-full sm:w-72">
              <SelectValue placeholder="Add a language" />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.filter((n) => !languages.some((l) => l.name === n)).map((n) => (
                <SelectItem key={n} value={n}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Jobs written in or requiring any other language are dropped. Press a language&apos;s level to switch it: with &quot;some&quot;, a job asking for a high level is kept and marked.</p>
          {writable.length > 0 && (
            <div className="mt-1 flex items-start justify-between gap-4 rounded-lg border bg-background/40 p-3">
              <Label htmlFor="job-write-in" className="grid cursor-pointer gap-1 leading-normal">
                <span>Write in the posting&apos;s language</span>
                <span className="text-xs font-normal text-muted-foreground">
                  Letters, answers and messages for a job posted in {writable.join(" or ")} are written in it. Off: always in English. Your CV stays as you wrote it.
                </span>
              </Label>
              <Switch id="job-write-in" checked={writeIn === "posting"} onCheckedChange={(on) => setWriteIn(on ? "posting" : "english")} />
            </div>
          )}
        </div>
      </fieldset>

      <div className="grid gap-3 rounded-xl border bg-muted/20 p-4">
        <p className="text-sm font-medium">What the app will search</p>
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="li-keywords">LinkedIn</Label>
            {!auto && titles.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setAuto(true)}>
                <RotateCcw aria-hidden="true" />
                Build from my titles
              </Button>
            )}
          </div>
          <Input
            id="li-keywords"
            value={keywords}
            onChange={(e) => {
              setAuto(false);
              setOwnKeywords(e.target.value);
            }}
            aria-describedby="li-keywords-hint"
          />
          <p id="li-keywords-hint" className="text-xs text-muted-foreground">
            {auto && !titles.length ? "Built from your titles once you add one." : keywordsProblem(keywords) ?? (auto ? "Built from your titles and levels. Edit it to write your own (AND, OR, quotes)." : "Your own words. LinkedIn understands AND, OR and quotes.")}
          </p>
          {!linkedInOn && <p className="text-xs text-muted-foreground">Not searched now: LinkedIn is off. You can switch it on in Settings, Search, after reading the warning there.</p>}
        </div>
        <div className="grid gap-1.5">
          <p className="text-sm">freehire{searches.length ? ` (${searches.length} searches)` : ""}</p>
          {searches.length ? (
            <ul className="grid gap-1 text-xs text-muted-foreground">
              {searches.map((s) => (
                <li key={s.name} className="rounded-md bg-background/40 px-2.5 py-1.5">
                  {s.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">Add a title to see them.</p>
          )}
          {remote && searches.length > 0 && <p className="text-xs text-muted-foreground">The remote ones look for remote jobs open to people where you search.</p>}
        </div>
      </div>

      <SaveRow pending={save.pending} saved={save.saved} error={save.error} disabled={!titles.length || tooMany || asking} />
    </form>
  );
}
