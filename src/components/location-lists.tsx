"use client";

import { Copy, Plus, Star, Trash2, X } from "lucide-react";
import { useState } from "react";
import { saveLocationLists } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { COUNTRIES, countryName, EUROPE } from "@/lib/places";
import { cn } from "@/lib/utils";
import type { ListPlace, LocationList } from "@/sources/locations";
import { SaveRow, useSave } from "./settings-forms";

const newId = () => `list-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const placeLabel = (p: ListPlace) => (p.kind === "country" ? countryName(p.code) : `${p.name}, ${countryName(p.country)} (the city only)`);
const samePlace = (a: ListPlace, b: ListPlace) =>
  a.kind === "country" ? b.kind === "country" && a.code === b.code : b.kind === "city" && a.country === b.country && a.name.toLowerCase() === b.name.toLowerCase();
const COUNTRY_ITEMS = COUNTRIES.map((c) => ({ value: c.code, label: c.name }));
const isFocus = (p: ListPlace) => p.kind === "country" && !!p.focus;

/** One location list: its name, whether collects use it, its places and remote jobs. */
function ListCard({ list, onChange, onCopy, onRemove, canRemove }: { list: LocationList; onChange: (l: LocationList) => void; onCopy: () => void; onRemove: () => void; canRemove: boolean }) {
  const [city, setCity] = useState("");
  const [cityCountry, setCityCountry] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const addPlace = (p: ListPlace) => {
    if (!list.places.some((q) => samePlace(p, q))) onChange({ ...list, places: [...list.places, p] });
  };
  const focused = list.places.filter(isFocus).length;
  const missingEurope = EUROPE.filter((c) => !list.places.some((p) => p.kind === "country" && p.code === c));
  const left = COUNTRIES.filter((c) => !list.places.some((p) => p.kind === "country" && p.code === c.code));

  return (
    <li className={cn("grid animate-rise gap-4 rounded-xl p-4 ring-1", list.active ? "bg-card shadow-[0_0_32px_-16px_var(--brand-2)] ring-(--brand-1)/40" : "bg-muted/30 ring-foreground/10")}>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`name-${list.id}`} className="sr-only">
          List name
        </label>
        <Input id={`name-${list.id}`} value={list.name} onChange={(e) => onChange({ ...list, name: e.target.value })} className="h-9 max-w-64 font-semibold" />
        <Label className="cursor-pointer">
          <Switch checked={list.active} onCheckedChange={(on) => onChange({ ...list, active: on })} />
          Use in collects
        </Label>
        <span className="text-sm text-muted-foreground">
          {list.places.length} place{list.places.length === 1 ? "" : "s"}
          {list.remote ? " + remote" : ""}
          {focused ? ` · ${focused} focus` : ""}
        </span>
        <div className="ml-auto flex gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={onCopy}>
            <Copy aria-hidden="true" />
            Copy
          </Button>
          {canRemove && (
            <Button type="button" variant="ghost" size="sm" onClick={() => (asking ? onRemove() : setAsking(true))} onBlur={() => setAsking(false)} className={asking ? "text-(--tone-red-fg)" : ""}>
              <Trash2 aria-hidden="true" />
              {asking ? "Press again to delete" : "Delete"}
            </Button>
          )}
        </div>
      </div>

      {list.places.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {list.places.map((p) => (
            <li
              key={p.kind === "country" ? p.code : `${p.country}-${p.name}`}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md pr-1 text-sm transition-colors",
                p.kind === "country" ? "pl-1" : "pl-2.5",
                isFocus(p) ? "bg-(--brand-1)/15 font-medium shadow-[0_0_16px_-6px_var(--brand-2)] ring-1 ring-(--brand-1)/45" : "bg-muted",
              )}
            >
              {p.kind === "country" && (
                <button
                  type="button"
                  aria-pressed={isFocus(p)}
                  aria-label={`${isFocus(p) ? "Stop focusing on" : "Focus on"} ${placeLabel(p)}`}
                  title={isFocus(p) ? "A focus country: searched every collect, deeper, and drafted first" : "Make it a focus country"}
                  onClick={() => onChange({ ...list, places: list.places.map((q) => (samePlace(p, q) ? { ...p, focus: !isFocus(p) } : q)) })}
                  className={cn("grid size-5 place-items-center rounded hover:bg-foreground/10", isFocus(p) ? "text-(--brand-1)" : "text-muted-foreground/60 hover:text-foreground")}
                >
                  <Star className={cn("size-3.5 transition-transform", isFocus(p) && "scale-110 fill-current")} aria-hidden="true" />
                </button>
              )}
              {placeLabel(p)}
              <button
                type="button"
                aria-label={`Remove ${placeLabel(p)}`}
                onClick={() => onChange({ ...list, places: list.places.filter((q) => !samePlace(p, q)) })}
                className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No places yet: add countries or cities below.</p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`country-${list.id}`}>Add a country</Label>
          <Select items={COUNTRY_ITEMS} value={null} onValueChange={(v) => v && addPlace({ kind: "country", code: String(v) })}>
            <SelectTrigger id={`country-${list.id}`} className="w-52">
              <SelectValue placeholder="Pick a country" />
            </SelectTrigger>
            <SelectContent>
              {left.map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={!missingEurope.length}
          onClick={() => onChange({ ...list, places: [...list.places, ...missingEurope.map((code) => ({ kind: "country" as const, code }))] })}
        >
          <Plus aria-hidden="true" />
          {missingEurope.length && missingEurope.length < EUROPE.length ? `Add the rest of Europe (${missingEurope.length})` : "Add all of Europe"}
        </Button>
        <div className="grid gap-1.5">
          <Label htmlFor={`city-${list.id}`}>Or a city only</Label>
          <div className="flex flex-wrap gap-2">
            <Input id={`city-${list.id}`} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Vancouver" className="w-36" />
            <Select items={COUNTRY_ITEMS} value={cityCountry} onValueChange={(v) => setCityCountry(v ? String(v) : null)}>
              <SelectTrigger aria-label="The city's country" className="w-44">
                <SelectValue placeholder="Its country" />
              </SelectTrigger>
              <SelectContent>
                {COUNTRIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              disabled={city.trim().length < 2 || !cityCountry}
              onClick={() => {
                addPlace({ kind: "city", name: city.trim(), country: cityCountry! });
                setCity("");
              }}
            >
              <Plus aria-hidden="true" />
              Add
            </Button>
          </div>
        </div>
      </div>

      <Label className="cursor-pointer font-normal">
        <Switch checked={list.remote} onCheckedChange={(on) => onChange({ ...list, remote: on })} />
        <span>
          <span className="font-medium">Remote jobs too</span>
          <span className="text-muted-foreground"> · ones you can do from where you live or from these places</span>
        </span>
      </Label>
    </li>
  );
}

/**
 * Your location lists, as many as you like. The lists switched on are where collects search (LinkedIn and
 * freehire) and where jobs may be; the others wait, unchanged, for when you switch them on.
 */
export function LocationListsEditor({ initial }: { initial: LocationList[] }) {
  const [lists, setLists] = useState(initial);
  const save = useSave();
  const changed = JSON.stringify(lists) !== JSON.stringify(initial);
  const on = lists.filter((l) => l.active);
  const update = (id: string, list: LocationList) => setLists((ls) => ls.map((l) => (l.id === id ? list : l)));

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!on.some((l) => l.places.length || l.remote)) return save.setError("Switch on at least one list that has a place, or remote jobs.");
        if (lists.some((l) => !l.name.trim())) return save.setError("Give every list a name.");
        save.run(() => saveLocationLists(lists));
      }}
    >
      <p className="text-sm text-muted-foreground">
        {on.length ? `Collects use ${on.map((l) => `“${l.name.trim() || "Unnamed"}”`).join(", ")}.` : "No list is on: switch one on for collects."} A job counts only in a place
        of the lists that are on; jobs already checked stay as they were. A star makes a country a focus: every collect searches it on its own and deeper, on freehire and
        LinkedIn, instead of waiting for its turn.
      </p>
      <ul className="grid gap-3">
        {lists.map((list) => (
          <ListCard
            key={list.id}
            list={list}
            onChange={(l) => update(list.id, l)}
            onCopy={() => setLists((ls) => [...ls, { ...list, id: newId(), name: `${list.name} (copy)`, active: false }])}
            onRemove={() => setLists((ls) => ls.filter((l) => l.id !== list.id))}
            canRemove={lists.length > 1}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => setLists((ls) => [...ls, { id: newId(), name: `List ${ls.length + 1}`, active: false, places: [], remote: false }])}>
          <Plus aria-hidden="true" />
          New list
        </Button>
        <SaveRow {...save} disabled={!changed} />
      </div>
    </form>
  );
}
