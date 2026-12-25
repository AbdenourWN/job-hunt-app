"use client";

import { Briefcase, ChevronDown, Globe, Landmark, Search, Sparkles, type LucideIcon } from "lucide-react";
import { useId, useState, useTransition, type ReactNode } from "react";
import { findCompanies, saveCompanyPrefs } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { FindWay } from "@/companies/find-prompt";
import { COMPANY_SIZES, isRegisterCountry, type CompanySize } from "@/db/schema";
import type { CompanyPrefs } from "@/db/settings";
import { usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { COMPANY_SIZE_INFO } from "./company-stages";
import { runsChanged } from "./live-runs";

const WAYS: { way: FindWay; title: string; what: string; icon: LucideIcon }[] = [
  { way: "jobs", title: "Your jobs only", what: "The employers of the jobs you collected, best scores first. No AI.", icon: Briefcase },
  { way: "quick", title: "Quick search", what: "Those, then employers the AI knows. Each one's website is checked.", icon: Sparkles },
  { way: "web", title: "Web search", what: "Those, then what a web search finds, young startups too. Needs Claude.", icon: Globe },
  { way: "register", title: "Sponsor register", what: "Those, then names from the Dutch or UK register of visa sponsors.", icon: Landmark },
];

/** Every country of your lists, as the search's "Where" shows it. */
const YOURS = "yours";

export interface Place {
  code: string;
  name: string;
}

/**
 * Where, how and for what kind of employer to search. What you say about sizes and sectors is saved as you change it:
 * the searches and the research both use it. Closed by default once you have companies: `open` starts it open.
 */
export function CompanySearch({
  yours,
  others,
  country,
  prefs,
  costs,
  visa,
  most,
  busy,
  open,
  children,
}: {
  yours: Place[];
  others: Place[];
  country: string | null;
  prefs: CompanyPrefs;
  costs: Record<FindWay, number>;
  visa: boolean;
  most: number;
  busy: boolean;
  open: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const [where, setWhere] = useState(country ?? (yours.length ? YOURS : ""));
  const [picked, setWay] = useState<FindWay>("quick");
  const [want, setWant] = useState(prefs);
  const [saved, setSaved] = useState<"" | "saved" | "failed">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [, saving] = useTransition();

  const hasRegister = where === YOURS ? yours.some((p) => isRegisterCountry(p.code)) : isRegisterCountry(where);
  const ways = WAYS.filter((w) => w.way !== "register" || (visa && hasRegister));
  const way = ways.some((w) => w.way === picked) ? picked : "quick";

  const save = (next: CompanyPrefs) => {
    if (JSON.stringify(next) === JSON.stringify(prefs)) return;
    saving(async () => {
      try {
        await saveCompanyPrefs(next);
        setSaved("saved");
      } catch {
        setSaved("failed");
      }
    });
  };
  const change = (next: CompanyPrefs) => {
    setWant(next);
    setSaved("");
  };

  const find = () =>
    start(async () => {
      setError(null);
      try {
        const queued = await findCompanies({ country: where === YOURS ? null : where, how: way, prefs: want });
        if (!queued) setError("A search is already waiting or running.");
        runsChanged();
      } catch {
        setError("The search didn't start. Try again.");
      }
    });

  const places = [...(yours.length ? [{ value: YOURS, label: yours.length === 1 ? yours[0].name : `All your places (${yours.length} countries)` }] : []), ...[...yours, ...others].map((p) => ({ value: p.code, label: p.name }))];

  return (
    <Card className="relative animate-rise gap-0 overflow-hidden py-0">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-brand" />
      <Collapsible defaultOpen={open}>
        <CollapsibleTrigger className="group/find flex min-h-14 w-full items-center gap-3 px-5 py-3.5 text-left outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand text-primary-foreground shadow-[0_0_22px_-6px_var(--brand-2)]">
            <Search className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Find new companies</span>
            <span className="block text-sm text-muted-foreground">{busy ? "A search is running now." : `In any country, up to ${most} at a time. Your own jobs' employers are free.`}</span>
          </span>
          <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[panel-open]/find:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="grid gap-5 border-t border-foreground/10 px-5 py-5">
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">How to search</legend>
              <div className={cn("grid gap-2.5 sm:grid-cols-2", ways.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
                {ways.map((w) => (
                  <label
                    key={w.way}
                    className="relative grid cursor-pointer content-start gap-1.5 rounded-xl bg-muted/20 p-3.5 ring-1 ring-foreground/10 transition-[box-shadow,background-color] hover:bg-muted/40 has-checked:bg-(--tone-violet-bg) has-checked:shadow-[0_0_26px_-12px_var(--brand-2)] has-checked:ring-(--brand-2) has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input type="radio" name={`${id}-way`} value={w.way} checked={way === w.way} onChange={() => setWay(w.way)} className="sr-only" />
                    <span className="flex items-center gap-2 font-medium">
                      <w.icon className="size-4 text-(--brand-2)" aria-hidden="true" />
                      {w.title}
                      <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{costs[w.way] ? `about ${usd(costs[w.way])}` : "free"}</span>
                    </span>
                    <span className="text-[13px] leading-relaxed text-muted-foreground">{w.what}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="grid content-start gap-1.5">
                <Label htmlFor={`${id}-where`}>Where</Label>
                <Select items={places} value={where} onValueChange={(v) => setWhere((v as string | null) ?? where)}>
                  <SelectTrigger id={`${id}-where`} className="h-10 w-full data-[size=default]:h-10">
                    <SelectValue placeholder="Pick a country" />
                  </SelectTrigger>
                  <SelectContent>
                    {yours.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Your places</SelectLabel>
                        <SelectItem value={YOURS}>{places[0].label}</SelectItem>
                        {yours.length > 1 &&
                          yours.map((p) => (
                            <SelectItem key={p.code} value={p.code}>
                              {p.name}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    )}
                    <SelectGroup>
                      <SelectLabel>Other countries</SelectLabel>
                      {others.map((p) => (
                        <SelectItem key={p.code} value={p.code}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid content-start gap-1.5">
                <span id={`${id}-size`} className="text-sm leading-none font-medium">
                  Size <span className="font-normal text-muted-foreground">(none picked means any)</span>
                </span>
                <ToggleGroup
                  multiple
                  variant="outline"
                  size="lg"
                  aria-labelledby={`${id}-size`}
                  className="flex-wrap"
                  value={want.sizes}
                  onValueChange={(v) => {
                    const next = { ...want, sizes: COMPANY_SIZES.filter((s) => (v as CompanySize[]).includes(s)) };
                    change(next);
                    save(next);
                  }}
                >
                  {COMPANY_SIZES.map((s) => {
                    const Info = COMPANY_SIZE_INFO[s];
                    return (
                      <ToggleGroupItem key={s} value={s} title={Info.hint} className="h-10 px-3.5 aria-pressed:border-(--brand-2) aria-pressed:bg-(--tone-violet-bg)">
                        <Info.icon aria-hidden="true" />
                        {Info.label}
                      </ToggleGroupItem>
                    );
                  })}
                </ToggleGroup>
              </div>
              <div className="grid content-start gap-1.5">
                <Label htmlFor={`${id}-likes`}>Sectors you like</Label>
                <Input id={`${id}-likes`} className="h-10" maxLength={300} value={want.likes} onChange={(e) => change({ ...want, likes: e.target.value })} onBlur={() => save(want)} placeholder="Health, education, climate" />
              </div>
              <div className="grid content-start gap-1.5">
                <Label htmlFor={`${id}-avoid`}>Leave out</Label>
                <Input id={`${id}-avoid`} className="h-10" maxLength={300} value={want.avoid} onChange={(e) => change({ ...want, avoid: e.target.value })} onBlur={() => save(want)} placeholder="Gambling, consultancies" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Gated feature="companies" label="Find companies" size="lg" className="h-11 px-5">
                <Button
                  size="lg"
                  className="h-11 bg-brand px-5 font-semibold text-primary-foreground shadow-[0_0_28px_-8px_var(--brand-2)] transition-[filter,box-shadow] hover:bg-brand hover:shadow-[0_0_32px_-6px_var(--brand-2)] hover:brightness-110"
                  disabled={pending || busy || !where}
                  onClick={find}
                >
                  <Search className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
                  {busy ? "Searching…" : "Find companies"}
                  {!busy && <span className="text-xs font-normal opacity-80">{costs[way] ? `about ${usd(costs[way])}` : "free"}</span>}
                </Button>
              </Gated>
              <span role="status" className={cn("text-sm", error || saved === "failed" ? "text-(--tone-red-fg)" : "text-muted-foreground")}>
                {error ?? (saved === "saved" ? "Preferences saved." : saved === "failed" ? "Your preferences didn't save. Try again." : "")}
              </span>
            </div>
            {children}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
