"use client";
/**
 * Checking what the AI read from a resume, or your own files: a row for each part, opened to edit it, and one save for
 * all of it. Used by setup and by an import in Settings. Where you and the resume say different things, you pick.
 */
import { Briefcase, Check, CircleAlert, FolderGit2, GraduationCap, Languages, type LucideIcon, NotebookPen, Pencil, Plus, Quote, Sparkles, TextQuote, UserRound, Wrench } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { saveResumeStep } from "@/app/setup-actions";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useKept } from "@/components/setup/step";
import { issuesForForm } from "@/profile/cv-form";
import { dateAdvice } from "@/profile/dates";
import { LIST_PARTS, type Pick } from "@/profile/merge";
import { differs, pickRow, problemText, REVIEW_ROWS, reviewIssues, ROW_PARTS, rowLines, rowNeeds, rowOf, type ReviewRow, type Side } from "@/profile/review";
import type { ReviewData } from "@/profile/review-data";
import type { FieldIssue } from "@/profile/save";
import type { Problem } from "@/setup/problem";
import { CvFields, CvScope, type CvSection } from "./cv-parts";
import { Field, fieldId, invalidProps, issueAt } from "./editor-bits";
import { ProfileFields } from "./profile-editor";

const LOOK: Record<ReviewRow, { icon: LucideIcon; title: string; sections: CvSection[] }> = {
  person: { icon: UserRound, title: "Your name and contact", sections: ["header", "contact"] },
  background: { icon: Quote, title: "In one line", sections: [] },
  experience: { icon: Briefcase, title: "Experience", sections: ["experience"] },
  skills: { icon: Wrench, title: "Skills", sections: ["skills"] },
  projects: { icon: FolderGit2, title: "Projects", sections: ["projects"] },
  education: { icon: GraduationCap, title: "Education", sections: ["education"] },
  summaries: { icon: TextQuote, title: "Summary for the top of your CV", sections: ["summaries"] },
  languages: { icon: Languages, title: "Languages and soft skills", sections: ["languages"] },
  profile: { icon: NotebookPen, title: "Notes for the AI", sections: [] },
};

export type Target = "cv" | "detailed";

/** The first pick for a row: yours where you have something. Your detailed resume takes everything that's new. */
const firstPick = (row: ReviewRow, target: Target): Pick => (target === "detailed" && ROW_PARTS[row].length && ROW_PARTS[row].every((p) => LIST_PARTS.includes(p)) ? "add" : "keep");

const sideFor = (data: ReviewData, target: Target): Side => (target === "detailed" ? { ...data.mine, cv: data.mine.detailed ?? data.mine.cv } : data.mine);

function start(data: ReviewData, target: Target): Side {
  let out = sideFor(data, target);
  if (!data.draft) return out;
  for (const row of REVIEW_ROWS) {
    const got = pickRow(row, sideFor(data, target), data.draft, firstPick(row, target), target === "detailed");
    out = { cv: { ...out.cv, ...got.cvPatch }, profile: got.profile ?? out.profile, background: got.background ?? out.background };
  }
  return out;
}

/** `keep`: remembers your changes under this name when you leave the page and come back. */
export function useReview(data: ReviewData, { open: startOpen = [], keep = null }: { open?: ReviewRow[]; keep?: string | null } = {}) {
  const [target, setTarget] = useState<Target>("cv");
  const [side, setSide] = useKept<Side>(keep && `${keep}.side`, () => start(data, "cv"));
  const [picks, setPicks] = useKept<Partial<Record<ReviewRow, Pick>>>(keep && `${keep}.picks`, {});
  const [open, setOpen] = useState<ReviewRow[]>(startOpen);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<FieldIssue[]>([]);
  const found = useMemo(() => reviewIssues(side.cv, side.background, side.profile), [side]);
  // Your name and contact details stay your CV's: a detailed resume hasn't got its own.
  const issues = target === "detailed" ? found.filter((i) => rowOf(i.path) !== "person") : found;

  const change = (patch: Partial<Side>) => {
    setSide((s) => ({ ...s, ...patch }));
    setRefused([]);
  };
  const toProblem = (i: FieldIssue): Problem => ({ field: i.path === "profile" ? "profile-intro" : i.path ? fieldId("cv", i.path) : "", text: problemText(i) });
  const show = (list: FieldIssue[]) => {
    setTried(true);
    setOpen((now) => [...new Set([...now, ...list.flatMap((i) => rowOf(i.path) ?? [])])]);
    return list.map(toProblem);
  };

  return {
    data, target, side, picks, open, issues: tried ? [...issues, ...refused] : [], waiting: issues,
    change,
    toggle: (row: ReviewRow) => setOpen((now) => (now.includes(row) ? now.filter((r) => r !== row) : [...now, row])),
    pick: (row: ReviewRow, pick: Pick) => {
      if (!data.draft) return;
      const got = pickRow(row, sideFor(data, target), data.draft, pick, target === "detailed");
      setPicks((p) => ({ ...p, [row]: pick }));
      setSide((s) => ({ cv: { ...s.cv, ...got.cvPatch }, profile: got.profile ?? s.profile, background: got.background ?? s.background }));
    },
    aim: (next: Target) => {
      setTarget(next);
      setPicks({});
      setTried(false);
      setSide(start(data, next));
    },
    /** Saves everything at once. What's wrong comes back with its row opened. */
    save: async (): Promise<Problem[]> => {
      if (issues.length) return show(issues);
      const result = await saveResumeStep({ cv: side.cv, profile: side.profile, background: side.background, target });
      if (result.ok) return [];
      const back = issuesForForm(result.issues, side.cv);
      setRefused(back);
      return show(back);
    },
  };
}
export type Review = ReturnType<typeof useReview>;

const PICKS: { value: Pick; label: string }[] = [
  { value: "keep", label: "Keep mine" },
  { value: "add", label: "Add what's new" },
  { value: "use", label: "Use the resume's" },
];

// Setup is read once, by someone new: its fields are as big as those of the other steps.
const BIGGER = "[&_[data-slot=input]]:h-11 [&_[data-slot=input]]:text-[15px] [&_[data-slot=textarea]]:text-[15px] [&_label]:text-[13px]";

/** `asked`: the next steps ask what the resume doesn't say, so it isn't pointed out here. */
export function ResumeReview({ review, asked = false }: { review: Review; asked?: boolean }) {
  const rows = REVIEW_ROWS.filter((r) => review.target === "cv" || r !== "person");
  return (
    <CvScope value="cv">
      <ul className="grid gap-2.5">
        {rows.map((row) => (
          <Row key={row} row={row} review={review} asked={asked} />
        ))}
      </ul>
    </CvScope>
  );
}

function Row({ row, review, asked }: { row: ReviewRow; review: Review; asked: boolean }) {
  const { data, side, target } = review;
  const { icon: Icon, sections } = LOOK[row];
  const open = review.open.includes(row);
  const lines = rowLines(row, side.cv, side.background, side.profile);
  const needs = rowNeeds(row, review.issues.length ? review.issues : review.waiting);
  const wrong = review.issues.some((i) => rowOf(i.path) === row);
  const advice = row === "experience" ? dateAdvice(side.cv.experience) : [];
  const written = row === "summaries" && side.cv.summaries.some((s) => data.written.includes(s.id) && s.text.trim() && data.draft?.cv.summaries.some((d) => d.id === s.id && d.text === s.text));
  const mine = sideFor(data, target);
  const choose = !!data.draft && differs(row, mine, data.draft);
  const count = row === "experience" ? side.cv.experience.length : row === "skills" ? side.cv.skills.reduce((n, g) => n + g.items.length, 0) : 0;
  // "6 found" only says something when the AI found them.
  const counted = count > 1 && (row === "experience" || !!data.draft);
  const title = row === "person" && side.cv.name.trim() ? side.cv.name : `${LOOK[row].title}${counted ? `, ${count} ${row === "experience" ? "jobs" : "found"}` : ""}`;
  const list = ["experience", "skills", "projects", "education", "summaries"].includes(row);

  return (
    <li id={list ? `cv-${row}` : undefined} className={cn("scroll-mt-6 rounded-2xl border bg-card p-4 transition-colors", wrong ? "border-(--tone-red-fg)/60" : needs || advice.length ? "border-(--tone-orange-fg)/45" : open && "border-primary/40")}>
      <div className="flex items-start gap-4">
        <span className="hidden size-9 shrink-0 place-items-center rounded-lg bg-muted text-primary sm:grid">
          <Icon className="size-4.5" aria-hidden="true" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5 text-[15px]">
          <h2 className="font-sans font-semibold">{title}</h2>
          {lines.length ? lines.map((l, i) => <p key={i} className="break-words text-muted-foreground">{l}</p>) : <p className="text-muted-foreground">Nothing here yet.</p>}
          {needs && (
            <Note tone={wrong ? "red" : "orange"} icon={CircleAlert}>
              {needs}
            </Note>
          )}
          {!open && advice.length > 0 && (
            <Note tone="orange" icon={CircleAlert}>
              {advice.length === 1 ? advice[0] : `${advice[0]} And ${advice.length - 1} more.`}
            </Note>
          )}
          {row === "profile" && !asked && !open && data.questions.length > 0 && (
            <Note tone="orange" icon={CircleAlert}>
              Your resume leaves {data.questions.length === 1 ? "one thing" : `${data.questions.length} things`} out that the AI would like to know. Open this to see {data.questions.length === 1 ? "it" : "them"}.
            </Note>
          )}
          {written && (
            <Note tone="violet" icon={Sparkles}>
              The AI wrote some of this itself, from your resume&apos;s facts. Read it once.
            </Note>
          )}
        </div>
        <button type="button" aria-expanded={open} onClick={() => review.toggle(row)} className={cn(buttonVariants({ variant: "outline" }), "h-11 gap-2 rounded-[10px] px-4 text-sm font-semibold")}>
          {open ? <Check className="size-4" aria-hidden="true" /> : lines.length ? <Pencil className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
          {open ? "Close" : lines.length ? "Edit" : "Add"}
          <span className="sr-only">{`: ${LOOK[row].title}`}</span>
        </button>
      </div>

      {choose && <Choice row={row} review={review} mine={mine} />}

      {open && (
        <div className={cn("mt-4 grid animate-rise gap-4 border-t pt-4", asked && BIGGER)}>
          {row === "background" ? (
            <Field id="cv-background" label="Your experience in one line" hint='Start with "a" or "an". Jobs are scored against it.' error={issueAt(review.issues, "background")}>
              <Input id="cv-background" value={side.background} maxLength={200} placeholder="a nurse with four years on surgical wards" onChange={(e) => review.change({ background: e.target.value })} {...invalidProps("cv-background", issueAt(review.issues, "background"))} />
            </Field>
          ) : row === "profile" ? (
            <>
              <p className="text-sm text-muted-foreground">The AI reads these notes with every job. Nobody else sees them.</p>
              {data.questions.length > 0 && (
                <div className="rounded-xl bg-(--tone-blue-bg) p-3.5 text-sm text-(--tone-blue-fg)">
                  <p className="font-medium">Your resume doesn&apos;t say:</p>
                  <ul className="mt-1 grid list-disc gap-1 pl-5">
                    {data.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              <ProfileFields doc={side.profile} onChange={(profile) => review.change({ profile })} />
            </>
          ) : (
            sections.map((s) => <CvFields key={s} section={s} cv={side.cv} issues={review.issues} detailed={target === "detailed"} onChange={(patch) => review.change({ cv: { ...side.cv, ...patch } })} />)
          )}
        </div>
      )}
    </li>
  );
}

/** You and the resume say different things: both, side by side, and what to keep. */
function Choice({ row, review, mine }: { row: ReviewRow; review: Review; mine: Side }) {
  const draft = review.data.draft!;
  const pick = review.picks[row] ?? firstPick(row, review.target);
  const canAdd = ROW_PARTS[row].length > 0 && ROW_PARTS[row].every((p) => LIST_PARTS.includes(p));
  const box = (label: string, s: Side, on: boolean) => (
    <div className={cn("rounded-xl border p-3 text-sm", on ? "border-primary/50 bg-primary/8" : "opacity-65")}>
      <p className="mb-1 text-xs font-semibold">{label}</p>
      {row === "person" && <p>{s.cv.name}</p>}
      {rowLines(row, s.cv, s.background, s.profile).map((l, i) => (
        <p key={i} className="break-words text-muted-foreground">
          {l}
        </p>
      ))}
    </div>
  );
  return (
    <div className="mt-4 grid gap-3 border-t pt-4">
      <p className="text-sm font-medium">Yours and the resume&apos;s are different. Which one?</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {box("Yours now", mine, pick !== "use")}
        {box("From the resume", draft, pick !== "keep")}
      </div>
      <ToggleGroup value={[pick]} onValueChange={(v) => v[0] && review.pick(row, v[0] as Pick)} variant="outline" aria-label={`${LOOK[row].title}: which one`} className="flex-wrap justify-self-start">
        {PICKS.filter((p) => p.value !== "add" || canAdd).map((p) => (
          <ToggleGroupItem key={p.value} value={p.value} className="h-10 px-3.5">
            {p.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function Note({ tone, icon: Icon, children }: { tone: "red" | "orange" | "violet"; icon: LucideIcon; children: ReactNode }) {
  return (
    <p className={cn("mt-1 flex items-start gap-2 text-sm", tone === "red" ? "text-(--tone-red-fg)" : tone === "orange" ? "text-(--tone-orange-fg)" : "text-(--tone-violet-fg)")}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
