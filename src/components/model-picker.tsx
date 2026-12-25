"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { useMemo } from "react";
import type { KnownModel, ModelInfo } from "@/ai/models";
import { cn } from "@/lib/utils";

/** One row of the picker: the model id you save, plus what helps you choose it. */
export interface PickItem {
  id: string;
  title: string | null;
  detail: string | null;
  free: boolean;
}

const LIMIT = 50;

const money = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const tokens = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}K`);

/** An added API's model: its name, price per million tokens (in and out) and context, when its list says. */
export function apiItem(m: ModelInfo): PickItem {
  const price = m.free ? "Free" : m.inPerM !== null && m.outPerM !== null ? `${money(m.inPerM)} in · ${money(m.outPerM)} out per 1M tokens` : null;
  const detail = [price, m.context ? `${tokens(m.context)} context` : null, m.efforts.length ? "effort" : null].filter(Boolean).join(" · ");
  return { id: m.id, title: m.name, detail: detail || null, free: m.free };
}

export function knownItem(m: KnownModel): PickItem {
  return { id: m.id, title: m.label, detail: m.note, free: false };
}

const haystack = (i: PickItem) => `${i.id} ${i.title ?? ""} ${i.free ? "free" : ""}`.toLowerCase();

/**
 * A text box that suggests models as you type: search by id, name or "free". You can also type a model that isn't
 * listed. When the box holds a listed model exactly, the whole list shows, so you can switch without clearing it.
 */
export function ModelPicker({ id, items, value, onChange, placeholder, invalid, describedBy }: { id: string; items: PickItem[]; value: string; onChange: (v: string) => void; placeholder: string; invalid?: boolean; describedBy?: string }) {
  const ids = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const query = value.trim().toLowerCase();
  const showAll = !query || ids.has(value.trim());
  const matches = showAll ? items.length : items.filter((i) => haystack(i).includes(query)).length;
  const hidden = Math.max(0, matches - LIMIT);

  return (
    <Autocomplete.Root
      items={items}
      value={value}
      onValueChange={(v) => onChange(v)}
      itemToStringValue={(i: PickItem) => i.id}
      filter={(i: PickItem, q: string) => showAll || haystack(i).includes(q.trim().toLowerCase())}
      limit={LIMIT}
      openOnInputClick
    >
      <Autocomplete.Input
        id={id}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="isolate z-50 outline-hidden" sideOffset={4}>
          <Autocomplete.Popup className="max-h-[min(var(--available-height),22rem)] w-[max(var(--anchor-width),20rem)] max-w-(--available-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none">
            <Autocomplete.Empty>
              <p className="px-2 py-2 text-sm text-muted-foreground empty:hidden">{items.length ? "No listed model matches. You can still use what you typed." : "No list for this AI: type the model's name."}</p>
            </Autocomplete.Empty>
            <Autocomplete.List>
              {(i: PickItem) => (
                <Autocomplete.Item key={i.id} value={i} className="relative grid cursor-default gap-0.5 rounded-md px-2 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{i.title ?? i.id}</span>
                    {i.free && <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Free</span>}
                  </span>
                  <span className={cn("truncate text-xs text-muted-foreground", !i.title && "hidden")}>{i.id}</span>
                  {i.detail && <span className="text-xs text-muted-foreground">{i.detail}</span>}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
            <Autocomplete.Status>{hidden > 0 ? <p className="px-2 py-1.5 text-xs text-muted-foreground">{`${hidden} more: type to narrow it down (try "free").`}</p> : null}</Autocomplete.Status>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
