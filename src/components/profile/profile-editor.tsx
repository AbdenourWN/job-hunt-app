"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { saveProfile } from "@/app/profile-actions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { FieldIssue } from "@/profile/save";
import { formatProfile, hintFor, SUGGESTED_SECTIONS, type ProfileDoc } from "@/profile/sections";
import { cn } from "@/lib/utils";
import { ErrorSummary, Field, ItemControls, moved, SaveBar } from "./editor-bits";

// About 4 characters per token for English text: close enough to compare sizes.
const tokens = (text: string) => Math.round(text.length / 4);

/** The profile's own words: who you are, then each section with its hint, and a menu to add one. */
export function ProfileFields({ doc, onChange: change }: { doc: ProfileDoc; onChange: (next: ProfileDoc) => void }) {
  const missing = SUGGESTED_SECTIONS.filter((s) => !doc.sections.some((d) => hintFor(d.title) === s.hint));
  const setSection = (i: number, patch: Partial<ProfileDoc["sections"][number]>) => change({ ...doc, sections: doc.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const addSection = (title: string) => {
    change({ ...doc, sections: [...doc.sections, { title, body: "" }] });
    requestAnimationFrame(() => document.getElementById(`profile-section-${doc.sections.length}-${title ? "body" : "title"}`)?.focus());
  };

  return (
    <>
      <Field id="profile-intro" label="Who you are" hint="A line or two: your name, your profession, your level.">
        <Textarea id="profile-intro" value={doc.intro} onChange={(e) => change({ ...doc, intro: e.target.value })} rows={3} placeholder="Your name, your profession and how long you have done it, and the kind of role you want next." className="field-sizing-content min-h-20" />
      </Field>

      <ol className="grid gap-3">
        {doc.sections.map((s, i) => {
          const hint = hintFor(s.title);
          return (
            <li key={i} className={cn("animate-rise grid gap-2 rounded-xl border bg-muted/30 p-3.5 transition-colors duration-200 focus-within:border-(--brand-1)/30 focus-within:bg-(--glow)")}>
              <div className="flex items-end gap-2">
                <Field id={`profile-section-${i}-title`} label="Section" className="flex-1">
                  <Input id={`profile-section-${i}-title`} value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} placeholder="Section title" className="font-medium" />
                </Field>
                <ItemControls index={i} count={doc.sections.length} label={`section ${s.title || i + 1}`} onMove={(to) => change({ ...doc, sections: moved(doc.sections, i, to) })} onRemove={() => change({ ...doc, sections: doc.sections.filter((_, j) => j !== i) })} />
              </div>
              <Textarea
                id={`profile-section-${i}-body`}
                aria-label={`${s.title || "Section"} text`}
                aria-describedby={hint ? `profile-section-${i}-hint` : undefined}
                value={s.body}
                onChange={(e) => setSection(i, { body: e.target.value })}
                rows={3}
                className="field-sizing-content min-h-20"
              />
              {hint && (
                <p id={`profile-section-${i}-hint`} className="text-xs text-muted-foreground">
                  {hint}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" className="w-fit border-dashed" />}>
          <Plus aria-hidden="true" />
          Add a section
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80">
          {missing.map((s) => (
            <DropdownMenuItem key={s.title} onClick={() => addSection(s.title)} className="grid gap-0.5 py-2">
              <span className="font-medium">{s.title}</span>
              <span className="text-xs text-muted-foreground">{s.hint}</span>
            </DropdownMenuItem>
          ))}
          {missing.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onClick={() => addSection("")}>Your own section</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/**
 * Your profile as sections. Every fit check and draft sends it to the AI as it is, so it should say what the AI
 * needs to judge a job: where you may work, your languages, experience, skills, what you want, your deal-breakers.
 */
export function ProfileEditor({ initial }: { initial: ProfileDoc }) {
  const [saved, setSaved] = useState(initial);
  const [doc, setDoc] = useState(initial);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [pending, start] = useTransition();
  const text = formatProfile(doc);
  const dirty = text !== formatProfile(saved);

  const change = (next: ProfileDoc) => {
    setDoc(next);
    setJustSaved(false);
  };
  const save = () =>
    start(async () => {
      const result = await saveProfile(doc);
      if (!result.ok) return setIssues(result.issues);
      setIssues([]);
      setSaved(doc);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3000);
    });

  return (
    <div className="grid gap-4">
      <ErrorSummary issues={issues} scope="profile" describe={() => "Profile"} />
      <p className="text-sm text-muted-foreground">
        Sent with every fit check and draft, about <span className="font-medium text-foreground tabular-nums">{tokens(text)}</span> tokens. Write plainly: the AI reads it as it is.
      </p>

      <ProfileFields doc={doc} onChange={change} />

      <SaveBar dirty={dirty} pending={pending} saved={justSaved} what="profile" onSave={save} onReset={() => (setDoc(saved), setIssues([]))} />
    </div>
  );
}
