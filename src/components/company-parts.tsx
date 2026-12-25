"use client";

import { FileSearch, Globe, MessagesSquare, Plus, RefreshCw, UserSearch, X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { addCompanyStep, findCompanyPeople, findOpinions, findPeopleForTop, readRegister, removeCompanyStep, researchCompanies, researchCompany, setCompanyWebsite } from "@/app/actions";
import { Input } from "@/components/ui/input";
import { usd } from "@/lib/format";
import { Gated, useClosed } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { COMPANY_STAGES, type CompanyStage } from "@/db/schema";
import { cn } from "@/lib/utils";
import { COMPANY_STAGE_INFO } from "./company-stages";
import { runsChanged } from "./live-runs";

/** Reads the country's sponsor register again now. */
export function ReadRegisterButton({ country, busy, read }: { country: string; busy: boolean; read: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending || busy}
      onClick={() =>
        start(async () => {
          await readRegister(country);
          runsChanged();
        })
      }
    >
      <RefreshCw className={cn(pending || busy ? "animate-spin" : "")} aria-hidden="true" />
      {busy ? "Reading…" : read ? "Read it again" : "Read it now"}
    </Button>
  );
}

const CHOICES = [...COMPANY_STAGES.map((s) => ({ value: s as CompanyStage | "note", label: `Moved to: ${COMPANY_STAGE_INFO[s].label}` })), { value: "note" as const, label: "Just a note" }];
type Choice = CompanyStage | "note";

/** What you most likely do next from here. */
const NEXT: Record<CompanyStage, Choice> = { found: "researched", researched: "people", people: "contacted", contacted: "replied", replied: "interview", interview: "note", later: "note", no: "note" };

/** Move a company along or add a note. */
export function CompanyStepForm({ companyId, stage }: { companyId: number; stage: CompanyStage }) {
  const [choice, setChoice] = useState<Choice>(NEXT[stage]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const empty = choice === "note" && !note.trim();

  const add = () =>
    start(async () => {
      setError(null);
      try {
        await addCompanyStep(companyId, { stage: choice === "note" ? null : choice, note: note.trim() || null });
        setNote("");
      } catch {
        setError("That didn't save. Try again.");
      }
    });

  return (
    <div className="grid gap-3 rounded-xl bg-muted/30 p-4 ring-1 ring-foreground/5">
      <div className="grid gap-1.5">
        <Label htmlFor={`company-step-${companyId}`}>What happened</Label>
        <Select items={CHOICES} value={choice} onValueChange={(v) => setChoice((v as Choice | null) ?? choice)}>
          <SelectTrigger id={`company-step-${companyId}`} className="w-full sm:w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CHOICES.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`company-note-${companyId}`}>Note</Label>
        <Textarea id={`company-note-${companyId}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you found, who you wrote to, what comes next…" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || empty} onClick={add} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
          <Plus aria-hidden="true" />
          Add
        </Button>
        {empty && <span className="text-sm text-muted-foreground">Write the note first.</span>}
        {error && <span className="text-sm text-(--tone-red-fg)">{error}</span>}
      </div>
    </div>
  );
}

/** Takes a step back out. The first press asks; the second, within a few seconds, removes it. */
export function RemoveCompanyStepButton({ id }: { id: number }) {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(t);
  }, [asking]);
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={pending}
      onClick={() => (asking ? start(() => removeCompanyStep(id)) : setAsking(true))}
      className={asking ? "text-(--tone-red-fg)" : "text-muted-foreground"}
    >
      <X aria-hidden="true" />
      {asking ? "Press again to remove" : "Remove"}
    </Button>
  );
}

/** Researches the companies not researched yet, of one country or all. Shown only when there are some; it says what they cost at most. */
export function ResearchCompaniesButton({ country, count, each, busy }: { country: string | null; count: number; each: number; busy: boolean }) {
  const [pending, start] = useTransition();
  if (!count && !busy) return null;
  return (
    <Gated feature="companies" label="Research" size="lg" className="h-10 px-4">
      <Button
        size="lg"
        variant="outline"
        className="h-10 px-4 font-semibold"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await researchCompanies(country);
            runsChanged();
          })
        }
        title="Reads each company's site and job board for free. The AI then says what it does and how well it fits you, only for the ones that show a sign of your field"
      >
        <FileSearch className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Researching…" : `Research ${count} ${count === 1 ? "company" : "companies"}`}
        {!busy && <span className="text-xs font-normal text-muted-foreground">up to {usd(count * each)}</span>}
      </Button>
    </Gated>
  );
}

/** Researches one company again. */
export function ResearchAgainButton({ id, done, busy, cost }: { id: number; done: boolean; busy: boolean; cost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="companies" label="Research it" size="lg">
      <Button
        variant="outline"
        size="lg"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await researchCompany(id);
            runsChanged();
          })
        }
      >
        <FileSearch className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Researching…" : done ? "Research again" : "Research it"}
        {!busy && <span className="text-xs font-normal text-muted-foreground">{cost}</span>}
      </Button>
    </Gated>
  );
}

/** Gives the company's website when the app couldn't find it, then researches it with that site. */
export function WebsiteForm({ id, website }: { id: number; website: string | null }) {
  const [value, setValue] = useState(website ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const why = await setCompanyWebsite(id, value);
      if (why) setError(why);
      else runsChanged();
    });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Globe className="size-4 text-muted-foreground" aria-hidden="true" />
      <Input aria-label="Company website" value={value} onChange={(e) => setValue(e.target.value)} placeholder="acme.com" className="h-9 w-56" />
      <Button type="submit" variant="outline" disabled={pending || !value.trim()}>
        {website ? "Change and research" : "Save and research"}
      </Button>
      {error && <span className="text-sm text-(--tone-red-fg)">{error}</span>}
    </form>
  );
}

/** Searches what people say about working at one company (a web search). */
export function FindOpinionsButton({ id, done, busy, cost }: { id: number; done: boolean; busy: boolean; cost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="companies" label="Find what people say">
      <Button
        variant="outline"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await findOpinions(id);
            runsChanged();
          })
        }
      >
        <MessagesSquare className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Searching…" : done ? "Search again" : "Find what people say"}
        {!busy && <span className="text-xs font-normal text-muted-foreground">{cost}</span>}
      </Button>
    </Gated>
  );
}

/** Finds people to write to at one company: its team page, GitHub, then a web search. */
export function FindPeopleButton({ id, again, busy, cost }: { id: number; again: boolean; busy: boolean; cost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="companies" label="Find people">
      <Button
        variant="outline"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await findCompanyPeople(id);
            runsChanged();
          })
        }
      >
        <UserSearch className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Searching…" : again ? "Search again" : "Find people"}
        {!busy && <span className="text-xs font-normal text-muted-foreground">{cost}</span>}
      </Button>
    </Gated>
  );
}

const TOP = [5, 10, 25];

/** Finds people at the best-fitting researched companies without a search yet: you pick how many, it shows what that costs. */
export function FindPeopleTopButton({ country, available, each, busy }: { country: string | null; available: number; each: number; busy: boolean }) {
  const closed = useClosed("companies");
  const [how, setHow] = useState(String(TOP[0]));
  const [pending, start] = useTransition();
  if ((!available && !busy) || closed) return null;
  const n = Math.min(Number(how), available);
  return (
    <div className="flex items-center gap-1.5">
      <Select items={TOP.map((t) => ({ value: String(t), label: `Top ${t}` }))} value={how} onValueChange={(v) => setHow(String(v ?? how))}>
        <SelectTrigger className="h-10 w-28" aria-label="How many companies">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TOP.map((t) => (
            <SelectItem key={t} value={String(t)}>
              Top {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        size="lg"
        variant="outline"
        className="h-10 px-4 font-semibold"
        disabled={pending || busy || !n}
        onClick={() =>
          start(async () => {
            await findPeopleForTop(country, n);
            runsChanged();
          })
        }
        title="Researched companies with no people search yet, best fit first: their team page, GitHub, then a web search each"
      >
        <UserSearch className={cn(pending || busy ? "animate-pulse" : "")} aria-hidden="true" />
        {busy ? "Finding people…" : `Find people at ${n}`}
        {!busy && <span className="text-xs font-normal text-muted-foreground">about {usd(n * each)}</span>}
      </Button>
    </div>
  );
}
