"use client";

import { Building2, Clock, FileText, Gauge, MailSearch, MessagesSquare, Radar, type LucideIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { saveAutoEvery, saveAutoTask } from "@/app/actions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { AutoTask } from "@/db/settings";
import { cn } from "@/lib/utils";

export interface AutoValues {
  on: Partial<Record<AutoTask, boolean>>;
  collectEveryHours: number;
  gmailEveryHours: number;
  /** Shown under a task: when it last ran, or why it can't run yet. */
  notes: Partial<Record<AutoTask, string>>;
}

interface TaskInfo {
  task: AutoTask;
  title: string;
  what: string;
  icon: LucideIcon;
  /** The tasks with a timer of their own you can change. */
  every?: "collect" | "mail";
}

const TIMED: TaskInfo[] = [
  { task: "collect", title: "Collect jobs", what: "Searches LinkedIn and freehire in your location lists, then runs the free checks. Free: no Claude.", icon: Radar, every: "collect" },
  { task: "mail", title: "Check Gmail", what: "Looks for replies about the applications you sent. Claude reads only the emails that name a company you applied to, about $0.02 a check.", icon: MailSearch, every: "mail" },
  { task: "freshness", title: "Freshness check", what: "Once a day: drops jobs that closed or very likely expired. Free: no Claude.", icon: Clock },
];

const FOLLOWING: TaskInfo[] = [
  { task: "fit", title: "Fit check after a collect", what: "Scores the jobs that passed the free checks, about $0.01 a job. Off: press Score in the Inbox.", icon: Gauge },
  { task: "draft", title: "Drafts after a fit check", what: "Drafts the best new jobs, up to your daily number, about $0.05 a draft. Off: pick the jobs and press Draft.", icon: FileText },
  { task: "research", title: "Research after a company search", what: "Researches the companies a search adds: one Claude request per 5 companies. Off: press Research.", icon: Building2 },
  { task: "opinions", title: "What people say after research", what: "One web search request per company that hires in your field. Off: press it on the company page.", icon: MessagesSquare },
];

const EVERY: Record<"collect" | "mail", { value: string; label: string }[]> = {
  collect: [
    { value: "3", label: "Every 3 hours" },
    { value: "6", label: "Every 6 hours" },
    { value: "12", label: "Every 12 hours" },
    { value: "24", label: "Once a day" },
  ],
  mail: [
    { value: "1", label: "Every hour" },
    { value: "3", label: "Every 3 hours" },
    { value: "6", label: "Every 6 hours" },
    { value: "12", label: "Every 12 hours" },
    { value: "24", label: "Once a day" },
  ],
};

function EverySelect({ task, hours }: { task: "collect" | "mail"; hours: number }) {
  const [value, setValue] = useState(String(hours));
  const [, start] = useTransition();
  const items = EVERY[task].some((o) => o.value === value) ? EVERY[task] : [...EVERY[task], { value, label: `Every ${value} hours` }];
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(v) => {
        if (!v) return;
        setValue(String(v));
        start(() => saveAutoEvery(task, Number(v)));
      }}
    >
      <SelectTrigger aria-label="How often" size="sm" className="w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TaskRow({ info, on, onChange, hours, note }: { info: TaskInfo; on: boolean; onChange: (on: boolean) => void; hours?: number; note?: string }) {
  const Icon = info.icon;
  const id = `auto-${info.task}`;
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border p-3.5 transition-colors duration-200",
        on ? "border-(--brand-1)/30 bg-(--glow)" : "border-border bg-muted/30",
      )}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-200",
          on ? "bg-brand text-primary-foreground shadow-sm" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block font-medium">{info.title}</span>
        <span className="block text-sm text-muted-foreground">{info.what}</span>
        {note && <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>}
      </label>
      {info.every && on && hours !== undefined && <EverySelect task={info.every} hours={hours} />}
      <Switch id={id} checked={on} onCheckedChange={onChange} aria-label={`${info.title}: ${on ? "on" : "off"}`} />
    </li>
  );
}

/** One switch per automatic task, all off until you switch one on. Each saves as you flip it. */
export function AutoTasks({ initial }: { initial: AutoValues }) {
  const [on, setOn] = useState(initial.on);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const flip = (task: AutoTask) => (value: boolean) => {
    setOn((o) => ({ ...o, [task]: value }));
    start(async () => {
      try {
        setError(null);
        await saveAutoTask(task, value);
      } catch {
        setOn((o) => ({ ...o, [task]: !value }));
        setError("Couldn't save that switch. Try again.");
      }
    });
  };
  const hours = { collect: initial.collectEveryHours, mail: initial.gmailEveryHours };
  const row = (info: TaskInfo) => (
    <TaskRow key={info.task} info={info} on={on[info.task] === true} onChange={flip(info.task)} hours={info.every ? hours[info.every] : undefined} note={initial.notes[info.task]} />
  );
  const count = Object.values(on).filter(Boolean).length;

  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">
        {count ? `${count} of 7 on.` : "All off: work starts only when you press a button."} The daily cap holds for everything, automatic or not. Timed tasks run only while the app runs; after time away
        each runs once as soon as it starts.
      </p>
      <section className="grid gap-2.5">
        <h3 className="text-sm font-semibold">On a timer</h3>
        <ul className="grid gap-2">{TIMED.map(row)}</ul>
      </section>
      <section className="grid gap-2.5">
        <h3 className="text-sm font-semibold">After other work</h3>
        <ul className="grid gap-2">{FOLLOWING.map(row)}</ul>
      </section>
      {error && <p className="text-sm text-(--tone-red-fg)">{error}</p>}
    </div>
  );
}
