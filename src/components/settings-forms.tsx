"use client";

import { Check, Plus, Save, Trash2, TriangleAlert, X } from "lucide-react";
import { useState, useTransition, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { removeAnswer, saveAnswer, saveSearchSettings } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Answer } from "@/db/drafts";
import { siteName } from "@/lib/sites";
import { cn } from "@/lib/utils";



function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** The Save button and what happened: saved, or why not. */
export function SaveRow({ pending, saved, error, disabled }: { pending: boolean; saved: boolean; error: string | null; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" size="lg" disabled={pending || disabled} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
        <Save aria-hidden="true" />
        Save
      </Button>
      {saved && (
        <span className="flex animate-in items-center gap-1.5 text-sm text-(--tone-green-fg) fade-in">
          <Check className="size-4" aria-hidden="true" />
          Saved
        </span>
      )}
      {error && <span className="text-sm text-(--tone-red-fg)">{error}</span>}
    </div>
  );
}

export function useSave() {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<boolean | void>) =>
    start(async () => {
      setSaved(false);
      setError(null);
      try {
        if ((await work()) === false) return;
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      } catch {
        setError("Not saved: a value is out of range.");
      }
    });
  return { pending, saved, error, setError, run };
}

/**
 * What a form holds: it starts as what is saved, and takes what is saved again when that changes, by your own save or
 * from elsewhere. Don't give the form a key made of its values instead: each save would then swap it for a new one, which
 * never says "Saved".
 */
export function useSavedValue<T extends object>(saved: T, onNew?: () => void): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(saved);
  const now = JSON.stringify(saved);
  const [from, setFrom] = useState(now);
  if (now !== from) {
    setFrom(now);
    setValue(saved);
    onNew?.();
  }
  return [value, setValue];
}

export interface SearchValues {
  days: number;
  perCollect: number;
  focusPages: number;
  focusUnstated: boolean;
  linkedInOn: boolean;
  skipSites: string[];
  /** The focus countries of the lists that are on, by name. */
  focus: string[];
  /** How many other places LinkedIn takes turns with: the rest of the places of the lists that are on. */
  places: number;
}

/** The sites a collect skips: one chip each, and a box to add one by name or address. */
function SkipSites({ sites, onChange }: { sites: string[]; onChange: (sites: string[]) => void }) {
  const [typed, setTyped] = useState("");
  const name = siteName(typed);
  const add = () => {
    if (!name) return;
    if (!sites.includes(name)) onChange([...sites, name]);
    setTyped("");
  };
  return (
    <div className="grid gap-2">
      {sites.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {sites.map((s) => (
            <li key={s} className="inline-flex h-7 items-center gap-1 rounded-md bg-(--tone-red-bg) pr-1 pl-2.5 text-sm text-(--tone-red-fg)">
              {s}
              <button
                type="button"
                aria-label={`Stop skipping ${s}`}
                onClick={() => onChange(sites.filter((x) => x !== s))}
                className="grid size-5 place-items-center rounded hover:bg-foreground/10"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No site is skipped.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <label htmlFor="skip-site" className="sr-only">
          A site to skip
        </label>
        <Input
          id="skip-site"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="jobleads or jobleads.com"
          className="w-56"
        />
        <Button type="button" variant="outline" disabled={!name} onClick={add}>
          <Plus aria-hidden="true" />
          Skip it
        </Button>
        {typed.trim() && !name && <span className="self-center text-sm text-(--tone-red-fg)">That isn&apos;t a site&apos;s name or address.</span>}
      </div>
    </div>
  );
}

/** How far back a collect looks, the LinkedIn searches, how deep focus countries go, and the sites to skip. */
export function SearchForm({ initial }: { initial: SearchValues }) {
  const [days, setDays] = useState(initial.days);
  const [perCollect, setPerCollect] = useState(initial.perCollect);
  const [focusPages, setFocusPages] = useState(initial.focusPages);
  const [focusUnstated, setFocusUnstated] = useState(initial.focusUnstated);
  const [linkedInOn, setLinkedInOn] = useState(initial.linkedInOn);
  const [skipSites, setSkipSites] = useState(initial.skipSites);
  const [dropped, setDropped] = useState<number | null>(null);
  const save = useSave();
  const rounds = Math.ceil(initial.places / Math.max(perCollect, 1));

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.run(async () => setDropped(await saveSearchSettings({ days, perCollect, focusPages, focusUnstated, linkedInOn, skipSites })));
      }}
    >
      <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
        <Field label="Posted in the last" htmlFor="days" hint="Days, for every search.">
          <Input id="days" type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </Field>
      </div>
      <div className="grid gap-2 rounded-xl border bg-muted/20 p-4">
        <Label htmlFor="linkedin-on" className="cursor-pointer">
          <Switch id="linkedin-on" checked={linkedInOn} onCheckedChange={setLinkedInOn} aria-describedby="linkedin-warning" />
          Search LinkedIn too
        </Label>
        <p id="linkedin-warning" className="flex items-start gap-2 text-sm text-(--tone-orange-fg)">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>LinkedIn&apos;s terms don&apos;t allow software that reads its pages automatically. The app reads only public pages, slowly and never signed in, but LinkedIn may still block your connection. Switching it on is your decision.</span>
        </p>
        {!linkedInOn && <p className="text-sm text-muted-foreground">While it&apos;s off, collects use freehire only. A LinkedIn link you add yourself is still read, once.</p>}
      </div>
      <div className={cn("grid gap-5 sm:grid-cols-2", !linkedInOn && "hidden")}>
        <Field
          label="LinkedIn pages per focus country"
          htmlFor="focus-pages"
          hint={
            initial.focus.length
              ? `${initial.focus.join(", ")}: every collect, 10 jobs a page. It stops sooner at the last page, or after two pages in a row with nothing new.`
              : "No focus country yet: star one in your location lists."
          }
        >
          <Input id="focus-pages" type="number" min={1} max={10} value={focusPages} onChange={(e) => setFocusPages(Number(e.target.value))} />
        </Field>
        <Field
          label={initial.focus.length ? "LinkedIn's other places per collect" : "LinkedIn places per collect"}
          htmlFor="per-collect"
          hint={`Your lists that are on have ${initial.places} ${initial.focus.length ? "other " : ""}places: LinkedIn takes turns with them, all in ${rounds} collect${rounds === 1 ? "" : "s"}. About 3 seconds a page; LinkedIn may refuse many.`}
        >
          <Input id="per-collect" type="number" min={1} max={60} value={perCollect} onChange={(e) => setPerCollect(Number(e.target.value))} />
        </Field>
      </div>
      <Label className="cursor-pointer font-normal">
        <Switch checked={focusUnstated} onCheckedChange={setFocusUnstated} />
        <span>
          <span className="font-medium">In focus countries, also jobs that state no level</span>
          <span className="text-muted-foreground">
            {" "}
            · freehire labels most jobs neither junior nor senior. This brings many more; the free checks and the fit check (about $0.01 a job) sort them.
          </span>
        </span>
      </Label>
      <Field label="Sites to skip" htmlFor="skip-site" hint="Collects never save jobs from these sites, and freehire leaves them out. Saving drops the jobs you have from them, unless you drafted or sent them: Restore brings one back.">
        <SkipSites sites={skipSites} onChange={setSkipSites} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SaveRow {...save} />
        {dropped ? <span className="text-sm text-muted-foreground">Dropped {dropped} job{dropped === 1 ? "" : "s"} from sites you skip.</span> : null}
      </div>
    </form>
  );
}

function AnswerCard({ answer }: { answer: Answer }) {
  const [v, setV] = useSavedValue({ question: answer.question, text: answer.answer });
  const [asking, setAsking] = useState(false);
  const save = useSave();
  const [removing, startRemove] = useTransition();
  const changed = v.question.trim() !== answer.question || v.text.trim() !== answer.answer;
  return (
    <li className="animate-rise rounded-xl bg-muted/40 p-4 ring-1 ring-foreground/5">
      <form
        className="grid gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          save.run(async () => {
            const ok = await saveAnswer({ id: answer.id, question: v.question, answer: v.text });
            if (!ok) save.setError("Another answer already has this question.");
            return ok;
          });
        }}
      >
        <label htmlFor={`q-${answer.id}`} className="sr-only">
          Question
        </label>
        <Input id={`q-${answer.id}`} value={v.question} onChange={(e) => setV({ ...v, question: e.target.value })} className="font-semibold" />
        <label htmlFor={`a-${answer.id}`} className="sr-only">
          Answer
        </label>
        <Textarea id={`a-${answer.id}`} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} rows={Math.min(8, Math.max(2, Math.ceil(v.text.length / 110)))} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SaveRow {...save} disabled={!changed} />
          <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)}>
            <Trash2 aria-hidden="true" />
            Remove
          </Button>
        </div>
      </form>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove this answer?</DialogTitle>
            <DialogDescription>“{answer.question}” and its answer are deleted. Drafts made before keep what they used.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
            <Button variant="destructive" disabled={removing} onClick={() => startRemove(() => removeAnswer(answer.id))}>
              Remove it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

/** Your saved answers: drafts skip the questions they cover, and the form filler will use them. */
export function AnswersEditor({ answers, controls }: { answers: Answer[]; controls?: ReactNode }) {
  const [question, setQuestion] = useState("");
  const [text, setText] = useState("");
  const save = useSave();
  return (
    <div className="grid gap-5">
      <form
        className="grid gap-2.5 rounded-xl p-4 ring-1 ring-(--brand-1)/30"
        onSubmit={(e) => {
          e.preventDefault();
          save.run(async () => {
            const ok = await saveAnswer({ question, answer: text });
            if (!ok) save.setError("An answer to this question exists already: edit it below.");
            else {
              setQuestion("");
              setText("");
            }
            return ok;
          });
        }}
      >
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Plus className="size-4" aria-hidden="true" />
          A new answer
        </p>
        <label htmlFor="new-q" className="sr-only">
          Question
        </label>
        <Input id="new-q" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="The question, as forms ask it: “When can you start?”" />
        <label htmlFor="new-a" className="sr-only">
          Answer
        </label>
        <Textarea id="new-a" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Your answer" />
        <SaveRow {...save} disabled={question.trim().length < 3 || !text.trim()} />
      </form>
      {controls}
      <ul className={cn("grid gap-3", !answers.length && "hidden")}>
        {answers.map((a) => (
          <AnswerCard key={a.id} answer={a} />
        ))}
      </ul>
    </div>
  );
}
