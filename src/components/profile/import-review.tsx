"use client";

import { ArrowLeft, ArrowRight, CircleHelp, PenLine, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { CvMode } from "@/db/settings";
import type { CvForm } from "@/profile/cv-form";
import { CV_PART_LABELS, CV_PARTS, defaultPicks, defaultProfilePicks, detailedPicks, LIST_PARTS, mergeCv, mergeProfile, samePart, profileKeys, profileText, type CvPart, type Pick } from "@/profile/merge";
import type { ProfileDoc } from "@/profile/sections";
import { cn } from "@/lib/utils";
import { ProfileTabs } from "./profile-tabs";

interface Side {
  profile: ProfileDoc;
  cv: CvForm;
}
type Target = "cv" | "detailed";

const cut = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
const EMPTY = <span className="text-muted-foreground italic">Empty</span>;

/** What a part of a CV holds, in a few lines, to compare yours with the draft's. */
function preview(cv: CvForm, part: CvPart, written: string[] = []): ReactNode {
  const list = (items: ReactNode[]) => (items.length ? <ul className="grid gap-0.5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : EMPTY);
  switch (part) {
    case "header":
      return [cv.name, cv.headline].filter(Boolean).join(" · ") || EMPTY;
    case "contact": {
      const bits = [cv.contact.location, cv.contact.email, cv.contact.phone, cv.contact.links.length ? `${cv.contact.links.length} link${cv.contact.links.length === 1 ? "" : "s"}` : ""].filter(Boolean);
      return bits.join(" · ") || EMPTY;
    }
    case "summaries":
      return list(
        cv.summaries
          .filter((s) => s.text.trim())
          .map((s) => (
            <span key={s.id}>
              <span className="font-medium">{s.id}</span>
              {written.includes(s.id) && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">written by the AI: check it</span>}
              <span className="block text-muted-foreground">{cut(s.text)}</span>
            </span>
          )),
      );
    case "skills":
      return list(cv.skills.map((g) => `${g.label || "Skills"}: ${cut(g.items.join(", "), 90)}`));
    case "experience":
      return list(cv.experience.map((e) => `${[e.role, e.company].filter(Boolean).join(" at ")}${e.dates ? ` (${e.dates})` : ""} · ${e.lines.length} line${e.lines.length === 1 ? "" : "s"}`));
    case "projects":
      return list(cv.projects.map((p) => `${p.name || "Project"} · ${p.lines.length} line${p.lines.length === 1 ? "" : "s"}`));
    case "education":
      return list(cv.education.map((e) => [e.degree, e.school, e.dates].filter(Boolean).join(", ")));
    case "languages":
    case "softSkills":
      return cv[part].join(", ") || EMPTY;
  }
}

/** One part: yours next to the draft's, and what to do with it. */
function Row({ label, mine, theirs, pick, onPick, canAdd, same }: { label: string; mine: ReactNode; theirs: ReactNode; pick: Pick; onPick: (p: Pick) => void; canAdd: boolean; same: boolean }) {
  return (
    <li className={cn("grid gap-3 rounded-xl border p-3.5 transition-colors duration-200 lg:grid-cols-[150px_1fr_1fr_auto] lg:items-start", pick === "keep" ? "bg-muted/30" : "border-(--brand-1)/30 bg-(--glow)")}>
      <p className="font-medium">{label}</p>
      <div className={cn("min-w-0 text-sm transition-opacity", pick === "use" && "opacity-50")}>
        <p className="mb-1 text-xs font-medium text-muted-foreground lg:hidden">Yours</p>
        {mine}
      </div>
      <div className={cn("min-w-0 text-sm transition-opacity", pick === "keep" && "opacity-50")}>
        <p className="mb-1 text-xs font-medium text-muted-foreground lg:hidden">From the resume</p>
        {same ? <span className="text-muted-foreground italic">Same as yours</span> : theirs}
      </div>
      <ToggleGroup value={[pick]} onValueChange={(v) => v[0] && onPick(v[0] as Pick)} variant="outline" size="sm" aria-label={`${label}: what to do`} className="justify-self-start">
        <ToggleGroupItem value="keep">Keep mine</ToggleGroupItem>
        {canAdd && <ToggleGroupItem value="add">Add new</ToggleGroupItem>}
        <ToggleGroupItem value="use">Use resume&apos;s</ToggleGroupItem>
      </ToggleGroup>
    </li>
  );
}

function Heads() {
  return (
    <div className="hidden px-3.5 text-xs font-medium text-muted-foreground lg:grid lg:grid-cols-[150px_1fr_1fr_auto] lg:gap-3">
      <span />
      <span>Yours</span>
      <span>From the resume</span>
      <span className="w-[262px]" />
    </div>
  );
}

/**
 * The draft from an imported resume, part by part next to yours. Each part starts as the draft's where yours is
 * empty, and yours where you have something. "Open in the editors" takes your picks there, not saved yet.
 */
export function ImportReview({ mine, draft, mode, written, questions, source, backHref = "/settings?tab=profile" }: { mine: Side & { detailed: CvForm | null }; draft: Side; mode: CvMode; written: string[]; questions: string[]; source: string; backHref?: string }) {
  const [target, setTarget] = useState<Target>("cv");
  const [picks, setPicks] = useState(() => defaultPicks(mine.cv, draft.cv));
  const toDetailed = target === "detailed";
  // A first detailed resume starts from your CV, so its name, contact details and anything you keep are there.
  const own = toDetailed ? (mine.detailed ?? mine.cv) : mine.cv;
  const aim = (next: Target) => {
    setTarget(next);
    setPicks(next === "detailed" ? detailedPicks(!!mine.detailed, draft.cv) : defaultPicks(mine.cv, draft.cv));
  };
  const [profilePicks, setProfilePicks] = useState(() => defaultProfilePicks(mine.profile, draft.profile));
  const [editing, setEditing] = useState(false);
  const taking = Object.values(picks).filter((p) => p !== "keep").length + Object.values(profilePicks).filter((p) => p !== "keep").length;

  if (editing) {
    return (
      <div className="grid gap-4">
        <div className="animate-rise flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <PenLine className="size-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p className="flex-1 text-sm">
            <span className="font-medium">Your picks, not saved yet.</span> Check the Profile and the {toDetailed ? "Detailed resume" : "CV"}, then press Save on each. Answer what the resume didn&apos;t say in the profile&apos;s sections.
          </p>
          <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
            <ArrowLeft aria-hidden="true" />
            Back to the picks
          </Button>
        </div>
        <ProfileTabs profile={mergeProfile(mine.profile, draft.profile, profilePicks)} cv={toDetailed ? mine.cv : mergeCv(mine.cv, draft.cv, picks)}
          detailed={toDetailed ? mergeCv(own, draft.cv, picks, true) : mine.detailed}
          mode={mode}
          saved={mine}
          start={toDetailed ? "detailed" : "profile"}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      {questions.length > 0 && (
        <section aria-labelledby="questions-title" className="animate-rise rounded-xl border border-(--brand-1)/25 bg-(--glow) p-4">
          <h2 id="questions-title" className="flex items-center gap-2 font-semibold">
            <CircleHelp className="size-4 text-(--brand-1)" aria-hidden="true" />
            What {source === "Pasted text" ? "your resume" : source} doesn&apos;t say
          </h2>
          <p className="text-sm text-muted-foreground">The AI needs these to judge jobs for you. You&apos;ll write them in your profile&apos;s sections next.</p>
          <ul className="mt-2 grid gap-1 pl-5 text-sm">
            {questions.map((q) => (
              <li key={q} className="list-disc">
                {q}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="cv-picks" className="grid gap-2">
        <h2 id="cv-picks" className="font-semibold">
          {toDetailed ? "Your detailed resume" : "Your CV"}
        </h2>
        <div className="grid gap-1.5">
          <ToggleGroup value={[target]} onValueChange={(v) => v[0] && aim(v[0] as Target)} variant="outline" aria-label="Where to take it">
            <ToggleGroupItem value="cv">My CV</ToggleGroupItem>
            <ToggleGroupItem value="detailed">My detailed resume</ToggleGroupItem>
          </ToggleGroup>
          <p className="text-sm text-muted-foreground">
            {toDetailed ? "The long version tailored CVs are written from. Add new also brings new lines for a job you already have." : "The one-page CV whose lines drafts choose from."}
          </p>
        </div>
        <Heads />
        <ul className="grid gap-2">
          {CV_PARTS.filter((p) => !toDetailed || LIST_PARTS.includes(p)).map((part) => {
            const same = samePart(own, draft.cv, part);
            return <Row key={part} label={CV_PART_LABELS[part]} mine={preview(own, part)} theirs={preview(draft.cv, part, written)} pick={picks[part]} onPick={(p) => setPicks({ ...picks, [part]: p })} canAdd={LIST_PARTS.includes(part)} same={same} />;
          })}
        </ul>
      </section>

      <section aria-labelledby="profile-picks" className="grid gap-2">
        <h2 id="profile-picks" className="font-semibold">
          Your profile
        </h2>
        <Heads />
        <ul className="grid gap-2">
          {profileKeys(mine.profile, draft.profile).map((k) => {
            const a = profileText(mine.profile, k).trim();
            const b = profileText(draft.profile, k).trim();
            const show = (t: string) => (t ? <span className="whitespace-pre-line">{cut(t, 260)}</span> : EMPTY);
            return <Row key={k} label={k === "intro" ? "Who you are" : k} mine={show(a)} theirs={show(b)} pick={profilePicks[k] ?? "keep"} onPick={(p) => setProfilePicks({ ...profilePicks, [k]: p })} canAdd={false} same={a === b} />;
          })}
        </ul>
      </section>

      <div className="sticky bottom-3 z-20 mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl border border-(--brand-1)/25 bg-popover/95 px-4 py-2.5 shadow-lg backdrop-blur">
        <p className="flex-1 text-sm">
          <Sparkles className="mr-1.5 inline size-4 text-(--brand-2)" aria-hidden="true" />
          Taking <span className="font-medium tabular-nums">{taking}</span> part{taking === 1 ? "" : "s"} from the resume
        </p>
        <Link href={backHref} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Cancel
        </Link>
        <Button size="sm" onClick={() => (setEditing(true), window.scrollTo({ top: 0 }))} className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110">
          Open in the editors
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
