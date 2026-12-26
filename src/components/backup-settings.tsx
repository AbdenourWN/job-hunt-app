"use client";

import { DatabaseBackup, HardDrive, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { backUpNow, saveBackup } from "@/app/data-actions";
import { SaveRow, useSavedValue } from "@/components/settings-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { BackupEvery } from "@/db/settings";
import { cn } from "@/lib/utils";

const EVERY: { value: BackupEvery; label: string }[] = [
  { value: "day", label: "Every day" },
  { value: "week", label: "Once a week" },
  { value: "2weeks", label: "Every 2 weeks" },
  { value: "month", label: "Once a month" },
  { value: "off", label: "Never" },
];

/** How often your data is backed up and where. The folder is typed or picked from the disks that are there now. */
export function BackupSettings({ initial, places }: { initial: { every: BackupEvery; folder: string }; places: { label: string; folder: string }[] }) {
  const [v, setV] = useSavedValue(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const change = (next: Partial<typeof v>) => {
    setV({ ...v, ...next });
    setSaved(false);
    setError(null);
  };
  const dirty = v.every !== initial.every || v.folder.trim() !== initial.folder;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const problem = await saveBackup(v).catch(() => "Not saved: something went wrong.");
          setError(problem);
          setSaved(!problem);
        });
      }}
    >
      <div className="grid gap-1.5 sm:max-w-56">
        <Label htmlFor="backup-every">How often</Label>
        <Select items={EVERY} value={v.every} onValueChange={(x) => x && change({ every: x })}>
          <SelectTrigger id="backup-every" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EVERY.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {v.every !== "off" && (
        <div className="grid gap-1.5">
          <Label htmlFor="backup-folder">Where</Label>
          <Input id="backup-folder" value={v.folder} onChange={(e) => change({ folder: e.target.value })} className="max-w-xl" spellCheck={false} aria-invalid={!!error || undefined} aria-describedby="backup-folder-hint" />
          <div className="flex flex-wrap gap-2">
            {places.map((p) => (
              <Button key={p.folder} type="button" variant="outline" size="sm" aria-pressed={v.folder === p.folder} onClick={() => change({ folder: p.folder })} className={cn(v.folder === p.folder && "border-(--brand-1)/50 bg-(--glow)")}>
                <HardDrive aria-hidden="true" />
                {p.label}
              </Button>
            ))}
          </div>
          <p id="backup-folder-hint" className="text-xs text-muted-foreground">
            The folder is made if it isn&apos;t there. A new folder gets its first backup right away.
          </p>
        </div>
      )}
      <SaveRow pending={pending} saved={saved && !dirty} error={error} disabled={!dirty} />
    </form>
  );
}

export function BackUpNowButton({ busy }: { busy: boolean }) {
  const [pending, start] = useTransition();
  const working = busy || pending;
  return (
    <Button size="sm" variant="outline" disabled={working} onClick={() => start(() => backUpNow())}>
      {working ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <DatabaseBackup aria-hidden="true" />}
      {working ? "Backing up…" : "Back up now"}
    </Button>
  );
}
