/** One draft, as Review and the Add a job page show it: what the checks found, the PDFs, the words to copy, Claude's choices. */
import { Ban, Download, ExternalLink, FileWarning, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { Draft } from "@/db/drafts";
import type { DraftFlag, TailoredLine } from "@/db/schema";
import type { Cv } from "@/profile/cv";
import { headlineFor } from "@/draft/headline";
import { languageName, letterWords } from "@/draft/language";
import { letterText } from "@/draft/letter";
import { cn } from "@/lib/utils";
import { EmptyNote, Notice, Panel, TONES, ToneBadge, type Tone } from "./bits";
import { buttonVariants } from "./ui/button";
import { CopyButton } from "./copy-button";
import { CollapsibleCard } from "./job-actions";

const CHECKS: Record<DraftFlag["check"], { title: string; tone: Tone; hint: string }> = {
  facts: { title: "Facts to check", tone: "red", hint: "Numbers and skills your files may not back" },
  writing: { title: "Writing", tone: "orange", hint: "Banned words, openers and punctuation" },
  length: { title: "Length", tone: "orange", hint: "The letter's word count" },
  pages: { title: "Pages", tone: "orange", hint: "Lines left out to keep one page" },
  ats: { title: "Tracking systems", tone: "blue", hint: "How an applicant tracking system reads the CV's PDF" },
  choice: { title: "Claude's choices", tone: "gray", hint: "Choices the app replaced with your defaults" },
  pdf: { title: "PDF", tone: "red", hint: "Problems building the files" },
};

const plain = (text: string) => text.replace(/\*\*/g, "");

/** What the free checks found, by check, each with the words that triggered it. `action` is the button that asks for fixes. */
export function FlagsPanel({ flags, action }: { flags: DraftFlag[]; action?: ReactNode }) {
  if (!flags.length) {
    return (
      <Panel title="Checks">
        <p className="flex items-center gap-2 text-sm text-(--tone-green-fg)">
          <ShieldCheck className="size-4" aria-hidden="true" />
          Nothing found. Read it once anyway before you send it.
        </p>
      </Panel>
    );
  }
  const groups = (Object.keys(CHECKS) as DraftFlag["check"][]).map((check) => ({ check, flags: flags.filter((f) => f.check === check) })).filter((g) => g.flags.length);
  return (
    <Panel title="Checks" description={action ? "They flag; they never rewrite. Suggest fixes asks Claude what to change, and nothing changes until you apply it." : "They flag; they never rewrite. Fix what's real in the letter text before you send it."} action={action}>
      <div className="grid gap-4">
        {groups.map(({ check, flags: list }) => (
          <div key={check}>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <span className="size-2 rounded-full" style={{ background: `var(--tone-${CHECKS[check].tone}-fg)` }} aria-hidden="true" />
              {CHECKS[check].title}
              <span className="font-normal text-muted-foreground">· {CHECKS[check].hint}</span>
            </h3>
            <ul className="grid gap-2">
              {list.map((f, i) => (
                <li key={`${f.label}-${i}`} className={cn("rounded-lg p-3 text-sm", TONES[CHECKS[check].tone])}>
                  <p className="font-medium">{f.label}</p>
                  {f.evidence && <p className="mt-1 break-words opacity-85">“{f.evidence}”</p>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function PdfPanel({ draft, kind }: { draft: Draft; kind: "cv" | "letter" }) {
  const title = kind === "cv" ? "CV" : "Cover letter";
  const src = `/drafts/${draft.id}/${kind}`;
  return (
    <Panel
      title={title}
      className="min-w-0 flex-[1_1_420px]"
      action={
        <div className="flex gap-2">
          <a href={src} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ExternalLink aria-hidden="true" />
            Open
          </a>
          <a href={`${src}?download`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download aria-hidden="true" />
            Download
          </a>
        </div>
      }
    >
      {/* The page drawn as an image (pdftoppm), so it shows in any browser; Open shows the real PDF. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- a local route's image, nothing to optimise */}
      <img
        src={`${src}?preview&v=${draft.id}`}
        alt={`The ${title.toLowerCase()} as it prints`}
        className="aspect-[1/1.414] w-full rounded-lg bg-white object-contain shadow-[0_18px_50px_-20px_rgb(0_0_0/0.8)] ring-1 ring-foreground/10"
      />
    </Panel>
  );
}

/** The two PDFs side by side, or why they're missing. */
export function PdfPanels({ draft }: { draft: Draft }) {
  if (!draft.folder) {
    return (
      <Panel title="PDFs">
        <EmptyNote title="The PDFs could not be built" icon={FileWarning}>
          See the PDF check above. Draft again once it’s fixed.
        </EmptyNote>
      </Panel>
    );
  }
  return (
    <div className="flex flex-wrap gap-5">
      <PdfPanel draft={draft} kind="cv" />
      <PdfPanel draft={draft} kind="letter" />
    </div>
  );
}

/** The letter and the answers as text, each with a Copy button. */
export function WordsPanels({ draft, name }: { draft: Draft; name: string }) {
  return (
    <div className="flex flex-wrap items-start gap-5">
      <Panel title="Letter text" description={`To ${draft.letter.company}, for ${draft.letter.role}${draft.letter.lang ? `, in ${languageName(draft.letter.lang)}` : ""}`} className="min-w-0 flex-[3_1_480px]" action={<CopyButton text={letterText(draft.letter, name)} />}>
        <div className="grid gap-3 text-sm leading-relaxed">
          <p>{draft.letter.greeting}</p>
          {draft.letter.paragraphs.map((p) => (
            <p key={p.slice(0, 40)}>{plain(p)}</p>
          ))}
          <p>
            {letterWords(draft.letter.lang).closing}
            <br />
            {name}
          </p>
        </div>
      </Panel>
      <Panel title="Form answers" description="For questions your saved answers don't cover" className="min-w-0 flex-[2_1_340px]">
        {draft.answers.length ? (
          <ul className="grid gap-4">
            {draft.answers.map((a) => (
              <li key={a.question} className="grid gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{a.question}</p>
                  <CopyButton text={a.answer} />
                </div>
                <p className="text-sm leading-relaxed text-foreground/85">{a.answer}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None needed: your saved answers cover this job.</p>
        )}
      </Panel>
    </div>
  );
}

/** A tailored CV's lines, each beside the words of your detailed resume it came from. */
function TailoredLines({ lines }: { lines: (TailoredLine & { text: string })[] }) {
  return (
    <ul className="grid gap-2">
      {lines.map((l, i) => {
        const same = l.from.length === 1 && plain(l.from[0]) === plain(l.text);
        return (
          <li key={i} className="grid gap-x-4 gap-y-1 rounded-lg bg-muted/40 p-3 text-sm leading-relaxed md:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">On this CV</p>
              {plain(l.text)}
            </div>
            <div className="text-muted-foreground">
              <p className="text-xs font-medium">In your resume</p>
              {same ? "The same words" : l.from.map((f) => <p key={f}>{plain(f)}</p>)}
              {l.why && <p className="mt-1 text-xs text-(--tone-orange-fg)">Your words are kept. The rewrite was refused: {l.why}.</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** What Claude chose from your CV: the summary, the lines shown, the skills order, and the posting's terms. */
export function ChoicesCard({ draft, cv }: { draft: Draft; cv: Cv | null }) {
  const missing = new Set(
    (draft.flags.find((f) => f.check === "ats" && f.label.startsWith("The CV doesn't mention"))?.evidence ?? "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean),
  );
  const entries = cv ? [...cv.experience.map((e) => ({ id: e.id, name: `${e.role}, ${e.company}`, lines: e.lines })), ...cv.projects.map((p) => ({ id: p.id, name: p.name, lines: p.lines }))] : [];
  return (
    <CollapsibleCard title={draft.tailored ? "The tailored CV beside your words, and the posting's terms" : "Claude's CV choices and the posting's terms"} defaultOpen={!!draft.tailored}>
      <div className="grid gap-5 px-4 py-4">
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Terms the posting asks for</h3>
          <div className="flex flex-wrap gap-1.5">
            {draft.keywords.map((k) => {
              const gap = missing.has(k.toLowerCase());
              return (
                <ToneBadge key={k} tone={gap ? "orange" : "green"} title={gap ? "Not in the CV" : "In the CV"}>
                  {gap && <Ban className="size-3" aria-hidden="true" />}
                  {k}
                </ToneBadge>
              );
            })}
          </div>
        </div>
        {!cv ? (
          <Notice tone="orange">Your CV file couldn’t be read, so only Claude’s ids show.</Notice>
        ) : (
          <>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Under your name{draft.cv.title ? "" : ": your own headline"}</h3>
              <p className="text-sm leading-relaxed">{headlineFor(cv, draft.cv.title)}</p>
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{draft.tailored ? (draft.tailored.ownSummary ? "Summary: your own" : "Summary, written for this job") : `Summary: ${draft.cv.summary}`}</h3>
              <p className="text-sm leading-relaxed">{plain(cv.summaries[draft.cv.summary] ?? "")}</p>
            </div>
            {entries
              .filter((e) => draft.cv.lines[e.id]?.length)
              .map((e) => (
                <div key={e.id}>
                  <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {e.name}
                    {!draft.tailored && ` · lines ${draft.cv.lines[e.id].join(", ")} of ${e.lines.length}`}
                  </h3>
                  {draft.tailored ? (
                    <TailoredLines lines={draft.cv.lines[e.id].map((n) => ({ text: e.lines[n - 1] ?? "", ...(draft.tailored!.sources[e.id]?.[n - 1] ?? { from: [] }) }))} />
                  ) : (
                    <ul className="grid list-disc gap-1 pl-5 text-sm leading-relaxed">
                      {draft.cv.lines[e.id].map((n) => (
                        <li key={n}>{plain(e.lines[n - 1] ?? "")}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            <div>
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Skills, in the order shown</h3>
              <dl className="grid gap-1 text-sm">
                {Object.entries(draft.cv.skills).map(([group, items]) => (
                  <div key={group} className="grid grid-cols-[140px_1fr] gap-3">
                    <dt className="text-muted-foreground">{group}</dt>
                    <dd>{items.join(", ")}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </>
        )}
      </div>
    </CollapsibleCard>
  );
}
