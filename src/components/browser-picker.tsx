"use client";

import { Loader2, Save } from "lucide-react";
import { useState, useTransition } from "react";
import { saveApplyBrowser } from "@/app/browser-actions";
import type { BrowserChoice } from "@/apply/browsers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * Which browser is the apply browser: your default one, one found on this computer, or a program you point to.
 * Each keeps its own sign-ins, so switching means signing in to job sites again in the new one.
 */
export function BrowserPicker({ initial, found, defaultLabel }: { initial: BrowserChoice; found: { id: string; name: string }[]; defaultLabel: string }) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const dirty = v.choice !== initial.choice || (v.choice === "custom" && (v.path ?? "") !== (initial.path ?? ""));
  const items = [{ value: "auto", label: defaultLabel }, ...found.map((b) => ({ value: b.id, label: b.name })), { value: "custom", label: "Another browser: give its program" }];

  return (
    <div className="grid gap-3">
      <div className="grid max-w-md gap-1.5">
        <Label htmlFor="apply-browser" className="text-xs text-muted-foreground">
          Browser
        </Label>
        <Select items={items} value={v.choice} onValueChange={(x) => x && (setV({ ...v, choice: x as BrowserChoice["choice"] }), setSaved(false), setError(null))}>
          <SelectTrigger id="apply-browser" className="w-full">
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
      </div>
      {v.choice === "custom" && (
        <div className="grid max-w-xl gap-1.5">
          <Label htmlFor="apply-browser-path" className="text-xs text-muted-foreground">
            Its program
          </Label>
          <Input id="apply-browser-path" value={v.path ?? ""} onChange={(e) => (setV({ ...v, path: e.target.value }), setSaved(false))} placeholder="C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" aria-invalid={!!error || undefined} aria-describedby="apply-browser-hint" />
          <p id="apply-browser-hint" className="text-xs text-muted-foreground">
            A Chromium-based browser (Brave, Chrome, Edge, Vivaldi, Opera, Chromium). Firefox and Safari can&apos;t fill forms here.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {dirty && (
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const problem = await saveApplyBrowser(v);
                setError(problem);
                setSaved(!problem);
              })
            }
            className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110"
          >
            {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save aria-hidden="true" />}
            Save
          </Button>
        )}
        <p role="status" className="text-sm empty:hidden">
          {error ? <span className="text-(--tone-red-fg)">{error}</span> : saved && !dirty ? <span className="text-(--tone-green-fg)">Saved. Sign in to job sites in it once, if it&apos;s new.</span> : null}
        </p>
      </div>
    </div>
  );
}
