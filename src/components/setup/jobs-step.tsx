"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { Loader2, MapPin, Sparkles, X } from "lucide-react";
import { useState, useTransition } from "react";
import { suggestSearchPlan } from "@/app/search-actions";
import { saveJobsStep } from "@/app/setup-actions";
import { CHIP, CHIP_X, ChipsInput } from "@/components/profile/editor-bits";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { MAX_TITLES } from "@/search/plan";
import { LEVEL_NAMES, SENIORITIES, type FreehireCategory, type Seniority } from "@/sources/freehire-vocab";
import type { ListPlace } from "@/sources/locations";
import { placeKey, placeLabel, placeOptions, type PlaceOption } from "@/sources/place-search";
import { BIG_INPUT, BIG_OUTLINE, Pill, Question, StepPage, useKept, useStep } from "./step";

export interface JobsProps {
  titles: string[];
  field: string;
  levels: Seniority[];
  categories: FreehireCategory[];
  places: ListPlace[];
  remote: boolean;
  /** Other location lists that are switched on: Settings has them. */
  otherLists: number;
  back: string | null;
  next: string;
  label?: string;
}

/** Step 4: the jobs to look for, and where. The app builds its searches from this. */
export function JobsStep({ back, next, label, otherLists, ...saved }: JobsProps) {
  const [titles, setTitles] = useKept<string[]>("jobs.titles", saved.titles);
  const [field, setField] = useKept("jobs.field", saved.field);
  const [levels, setLevels] = useKept<Seniority[]>("jobs.levels", saved.levels);
  const [categories, setCategories] = useKept<FreehireCategory[]>("jobs.categories", saved.categories);
  const [places, setPlaces] = useKept<ListPlace[]>("jobs.places", saved.places);
  const [remote, setRemote] = useKept("jobs.remote", saved.remote);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, startAsk] = useTransition();
  const step = useStep("jobs", () => saveJobsStep({ titles, field, levels, categories, places, remote }), next);

  const suggest = () =>
    startAsk(async () => {
      setNote(null);
      try {
        const r = await suggestSearchPlan({ field: field.slice(0, 80), titles: titles.slice(0, MAX_TITLES).map((t) => t.slice(0, 60)), levels, places: [...places.slice(0, 40).map(placeLabel), ...(remote ? ["remote"] : [])].join(", ").slice(0, 1000) });
        if ("error" in r) return setNote({ ok: false, text: r.error });
        setTitles(r.answer.titles);
        setField(r.answer.field.slice(0, 80));
        setLevels(r.answer.levels);
        setCategories(r.answer.categories);
        step.clear("jobs-titles");
        step.clear("jobs-field");
        setNote({ ok: true, text: r.answer.note });
      } catch {
        setNote({ ok: false, text: "The AI couldn't be asked. Try again, or write them yourself." });
      }
    });

  return (
    <StepPage title="What jobs do you want?" lead="The app looks for these jobs in these places." step={step} back={back} label={label}>
      <Question
        id="jobs-titles"
        label="Job titles"
        error={step.at("jobs-titles")}
        hint={`As job ads write them, up to ${MAX_TITLES}. Press Enter after each one.`}
        action={
          <button type="button" onClick={suggest} disabled={asking} title="One short AI request" className={cn(BIG_OUTLINE, "text-sm text-primary")}>
            {asking ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
            {asking ? "Reading your resume…" : "Suggest from my resume"}
          </button>
        }
      >
        <ChipsInput large id="jobs-titles" values={titles} onChange={(v) => (setTitles(v), step.clear("jobs-titles"))} placeholder="Add a title" invalid={!!step.at("jobs-titles")} />
        <p role="status" className={cn("text-sm empty:hidden", note?.ok === false && "text-(--tone-red-fg)")}>
          {note?.text}
        </p>
      </Question>

      <Question id="jobs-field" label="Your field" error={step.at("jobs-field")}>
        <Input id="jobs-field" value={field} maxLength={80} onChange={(e) => (setField(e.target.value), step.clear("jobs-field"))} placeholder="Marketing, nursing, accounting, backend development…" aria-invalid={!!step.at("jobs-field") || undefined} className={BIG_INPUT} />
      </Question>

      <Question group id="jobs-levels" label="Level" note="Pick any that fit" hint={levels.length ? undefined : "None picked: every level."}>
        <div className="flex flex-wrap gap-2.5">
          {SENIORITIES.map((s) => (
            <Pill key={s} on={levels.includes(s)} onClick={() => setLevels((all) => (all.includes(s) ? all.filter((x) => x !== s) : [...all, s]))}>
              {LEVEL_NAMES[s]}
            </Pill>
          ))}
        </div>
      </Question>

      <Question id="jobs-places" label="Where" error={step.at("jobs-places")} hint={otherLists ? `You have ${otherLists} more list${otherLists === 1 ? "" : "s"} of places switched on: Settings, Search has ${otherLists === 1 ? "it" : "them"}.` : undefined}>
        <PlacesBox places={places} invalid={!!step.at("jobs-places")} onChange={(p) => (setPlaces(p), step.clear("jobs-places"))} />
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[15px]">
          <Switch checked={remote} onCheckedChange={(on) => (setRemote(on), step.clear("jobs-places"))} />
          Remote jobs too
        </label>
      </Question>
    </StepPage>
  );
}

/** One box for countries and cities: type, pick, and it becomes a chip. */
function PlacesBox({ places, invalid, onChange }: { places: ListPlace[]; invalid: boolean; onChange: (p: ListPlace[]) => void }) {
  const [text, setText] = useState("");
  const options = placeOptions(text, places);
  return (
    <div className={cn("flex min-h-13 flex-wrap items-center gap-2 rounded-[10px] border border-input p-1.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30", invalid && "border-destructive ring-3 ring-destructive/20")}>
      {places.map((p) => (
        <span key={placeKey(p)} className={CHIP} title={p.kind === "city" ? "This city only" : undefined}>
          <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{placeLabel(p)}</span>
          <button type="button" onClick={() => onChange(places.filter((q) => placeKey(q) !== placeKey(p)))} aria-label={`Remove ${placeLabel(p)}`} className={CHIP_X}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </span>
      ))}
      <Autocomplete.Root
        items={options}
        filter={null}
        value={text}
        autoHighlight
        openOnInputClick
        itemToStringValue={(o: PlaceOption) => o.label}
        onValueChange={(v, details) => {
          const picked = details.reason === "item-press" ? options.find((o) => o.label === v) : undefined;
          if (picked) onChange([...places, ...picked.places]);
          setText(picked ? "" : v);
        }}
      >
        <Autocomplete.Input
          id="jobs-places"
          placeholder={places.length ? "Add more…" : "Add a country or city"}
          aria-invalid={invalid || undefined}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !text && places.length) onChange(places.slice(0, -1));
          }}
          className="h-10 min-w-44 flex-1 bg-transparent px-2 text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <Autocomplete.Portal>
          <Autocomplete.Positioner className="isolate z-50 outline-hidden" sideOffset={10} align="start">
            <Autocomplete.Popup className="max-h-[min(var(--available-height),20rem)] w-80 max-w-(--available-width) overflow-y-auto rounded-xl bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
              <Autocomplete.Empty>
                <p className="px-3 py-2 text-sm text-muted-foreground empty:hidden">For another city, type its country too, like Ghent, Belgium.</p>
              </Autocomplete.Empty>
              <Autocomplete.List>
                {(o: PlaceOption) => (
                  <Autocomplete.Item key={o.id} value={o} className="flex min-h-10 cursor-default items-center justify-between gap-3 rounded-lg px-3 text-[15px] outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground">
                    <span className="truncate">{o.label}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{o.detail}</span>
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
    </div>
  );
}
