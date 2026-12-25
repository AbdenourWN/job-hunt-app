"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { DayCost } from "@/db/activity";
import { usd } from "@/lib/format";
import { cn } from "@/lib/utils";

// The fixed order (bottom to top, and in the legend): the series follow the purpose, never their size.
const SERIES = [
  { key: "draft", label: "Drafts", color: "var(--series-1)" },
  { key: "fit", label: "Fit checks", color: "var(--series-2)" },
  { key: "other", label: "Other", color: "var(--series-3)" },
] as const;

const PLOT = 190;
const total = (d: DayCost) => d.draft + d.fit + d.other;
const FORMATS = { short: { day: "numeric" }, month: { day: "numeric", month: "short" }, long: { weekday: "short", day: "numeric", month: "short" } } as const;
const dayName = (day: string, style: keyof typeof FORMATS) => new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", FORMATS[style]);

/** A clean top for the axis: the smallest round step that fits the biggest day in four steps or fewer. */
function scale(max: number) {
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

/** What Claude cost each day, stacked by purpose. Hover or focus a day for its numbers; the table shows them all. */
export function CostChart({ days }: { days: DayCost[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);
  const used = SERIES.filter((s) => days.some((d) => d[s.key] > 0));
  const max = Math.max(...days.map(total));
  const { top, ticks } = scale(max || 0.05);
  const peak = days.findIndex((d) => total(d) === max && max > 0);
  const today = days.length - 1;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-muted-foreground" aria-label="Legend">
          {(used.length ? used : SERIES.slice(0, 2)).map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="size-3 rounded-[3px]" style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          <Button variant={view === "chart" ? "secondary" : "ghost"} size="sm" onClick={() => setView("chart")} aria-pressed={view === "chart"}>
            <BarChart3 aria-hidden="true" />
            Chart
          </Button>
          <Button variant={view === "table" ? "secondary" : "ghost"} size="sm" onClick={() => setView("table")} aria-pressed={view === "table"}>
            <Table2 aria-hidden="true" />
            Table
          </Button>
        </div>
      </div>

      {view === "table" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 font-medium">Day</th>
                {SERIES.map((s) => (
                  <th key={s.key} className="py-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
                <th className="py-2 text-right font-medium">Requests</th>
                <th className="py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day} className="border-b border-border/50">
                  <td className="py-2">{dayName(d.day, "long")}</td>
                  {SERIES.map((s) => (
                    <td key={s.key} className="py-2 text-right">
                      {d[s.key] ? usd(d[s.key]) : "-"}
                    </td>
                  ))}
                  <td className="py-2 text-right">{d.requests || "-"}</td>
                  <td className="py-2 text-right font-semibold">{total(d) ? usd(total(d)) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-[44px_1fr] gap-2">
          {/* The y axis: clean round values; the hairlines sit behind the columns. */}
          <div className="relative text-right text-xs text-muted-foreground tabular-nums" style={{ height: PLOT }}>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: PLOT - (t / top) * PLOT }}>
                {usd(t)}
              </span>
            ))}
          </div>
          <div>
            <div className="relative" style={{ height: PLOT }} onPointerLeave={() => setActive(null)}>
              {ticks.map((t) => (
                <span key={t} className="absolute inset-x-0 h-px bg-border/70" style={{ top: PLOT - (t / top) * PLOT }} aria-hidden="true" />
              ))}
              <div className="absolute inset-0 flex">
                {days.map((d, i) => {
                  const parts = SERIES.map((s) => ({ ...s, value: d[s.key] })).filter((p) => p.value > 0);
                  return (
                    <div
                      key={d.day}
                      tabIndex={0}
                      role="img"
                      aria-label={`${dayName(d.day, "long")}: ${total(d) ? usd(total(d)) : "nothing"}`}
                      className="relative flex flex-1 cursor-default items-end justify-center outline-none focus-visible:bg-foreground/5"
                      onPointerEnter={() => setActive(i)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(null)}
                    >
                      {i === peak && (
                        <span className="absolute text-xs font-semibold tabular-nums" style={{ bottom: (total(d) / top) * PLOT + 6 }}>
                          {usd(total(d))}
                        </span>
                      )}
                      <div className={cn("flex w-[min(24px,60%)] animate-in flex-col-reverse gap-[2px] duration-700 slide-in-from-bottom-4 fade-in", active === i && "brightness-125")}>
                        {parts.map((p, k) => (
                          <span
                            key={p.key}
                            className={cn("block", k === parts.length - 1 && "rounded-t-[4px]")}
                            style={{ height: Math.max(2, (p.value / top) * PLOT - 2), background: p.color }}
                          />
                        ))}
                      </div>
                      {active === i && (
                        // Inside the plot, beside the column: toward the middle, so it never leaves the card.
                        <div
                          className="pointer-events-none absolute top-1 z-10 w-max min-w-40 animate-in rounded-lg bg-popover px-3 py-2.5 text-sm shadow-xl ring-1 ring-foreground/15 duration-150 fade-in"
                          style={i > days.length / 2 ? { right: "calc(50% + 18px)" } : { left: "calc(50% + 18px)" }}
                        >
                          <p className="mb-1.5 text-xs text-muted-foreground">{dayName(d.day, "long")}</p>
                          {SERIES.filter((s) => d[s.key] > 0).map((s) => (
                            <p key={s.key} className="flex items-center gap-2">
                              <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                              <span className="font-semibold tabular-nums">{usd(d[s.key])}</span>
                              <span className="text-muted-foreground">{s.label}</span>
                            </p>
                          ))}
                          <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
                            {total(d) ? `${usd(total(d))} in ${d.requests} request${d.requests === 1 ? "" : "s"}` : "No requests"}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-2 flex text-xs text-muted-foreground">
              {days.map((d, i) => (
                <span key={d.day} className={cn("flex-1 text-center tabular-nums", i === today && "font-semibold text-foreground")}>
                  {i === today ? "Today" : i === 0 || d.day.endsWith("-01") ? dayName(d.day, "month") : dayName(d.day, "short")}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
