"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { addApplicationStep, removeApplicationStep } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ApplicationStage } from "@/db/schema";
import { STAGE_INFO } from "./stages";

const CHOICES = [
  ...(["heard", "interview", "offer", "rejected"] as const).map((s) => ({ value: s, label: `Moved to: ${STAGE_INFO[s].label}` })),
  { value: "note" as const, label: "Just a note" },
];
type Choice = (typeof CHOICES)[number]["value"];

/** What you most likely do next from here. "Applied" is never a choice: only a confirmation email shows it. */
const NEXT: Record<ApplicationStage, Choice> = { sent: "heard", applied: "heard", heard: "interview", interview: "interview", offer: "note", rejected: "note" };

/** Move an application along or add a note, with a day if it has one (an interview's). */
export function StepForm({ jobId, stage }: { jobId: number; stage: ApplicationStage }) {
  const [choice, setChoice] = useState<Choice>(NEXT[stage]);
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const empty = choice === "note" && !note.trim();

  const add = () =>
    start(async () => {
      setError(null);
      try {
        await addApplicationStep(jobId, { stage: choice === "note" ? null : choice, note: note.trim() || null, day: day || null });
        setNote("");
        setDay("");
      } catch {
        setError("That didn't save. Try again.");
      }
    });

  return (
    <div className="grid gap-3 rounded-xl bg-muted/30 p-4 ring-1 ring-foreground/5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div className="grid gap-1.5">
          <Label htmlFor={`step-${jobId}`}>What happened</Label>
          <Select items={CHOICES} value={choice} onValueChange={(v) => setChoice((v as Choice | null) ?? choice)}>
            <SelectTrigger id={`step-${jobId}`} className="w-full">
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
          <Label htmlFor={`day-${jobId}`}>Day (if it has one)</Label>
          <Input id={`day-${jobId}`} type="date" value={day} onChange={(e) => setDay(e.target.value)} className="dark:scheme-dark" />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`note-${jobId}`}>Note</Label>
        <Textarea id={`note-${jobId}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who wrote, what they asked, what comes next…" />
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
export function RemoveStepButton({ id }: { id: number }) {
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
      onClick={() => (asking ? start(() => removeApplicationStep(id)) : setAsking(true))}
      className={asking ? "text-(--tone-red-fg)" : "text-muted-foreground"}
    >
      <X aria-hidden="true" />
      {asking ? "Press again to remove" : "Remove"}
    </Button>
  );
}
