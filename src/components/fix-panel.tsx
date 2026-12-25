"use client";
/**
 * Fixing a draft's flags. Suggest fixes asks Claude once; the panel below it lists what came back, for you to tick.
 * Words and CV lines start ticked: you read them here and they claim nothing new. A term starts unticked: it adds a
 * claim to a CV in your name, so it's yours to say yes to. Applying is free and makes a new draft. Decline takes a
 * suggestion off for good: it's kept below, where you can undo it, and asking again won't bring it back. Where
 * Claude says a flag needs no change, you can agree and clear it. What the code threw out is listed with its reason.
 */
import { Check, Sparkles, Undo2, Wand2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { applyDraftFixes, clearFlag, declineFix, suggestFixes } from "@/app/actions";
import type { DraftFix, DraftFixes } from "@/db/schema";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MAIN } from "./apply-buttons";
import { Panel } from "./bits";
import { runsChanged } from "./live-runs";
import { Gated } from "@/components/gates";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

/** The paid button. It only ever runs when pressed. */
export function SuggestFixesButton({ draftId, cost, again, busy }: { draftId: number; cost: string; again: boolean; busy: boolean }) {
  const [pending, start] = useTransition();
  const press = () =>
    start(async () => {
      await suggestFixes(draftId);
      runsChanged();
    });
  return (
    <Gated feature="draft" label="Suggest fixes">
      <Button variant={again ? "outline" : "default"} disabled={pending || busy} onClick={press} className={again ? undefined : MAIN}>
        <Sparkles className={busy ? "animate-pulse" : ""} aria-hidden="true" />
        {busy ? "Working…" : again ? "Suggest again" : "Suggest fixes"}
        {!busy && <span className="text-xs font-normal opacity-80">{cost}</span>}
      </Button>
    </Gated>
  );
}

/** Words going and words coming, said in words as well as colour. */
function Change({ label, good, children }: { label: string; good?: boolean; children: ReactNode }) {
  return (
    <span className={cn("rounded-md px-2.5 py-1.5 text-sm break-words", good ? "bg-(--tone-green-bg)" : "bg-(--tone-red-bg)")}>
      <span className="mr-1.5 text-xs font-semibold opacity-75">{label}</span>
      {children}
    </span>
  );
}

/** What one suggestion changes. */
function FixBody({ fix }: { fix: DraftFix }) {
  if (fix.kind === "words") {
    return (
      <>
        <span className="text-xs text-muted-foreground">{fix.flags.join(" · ")}</span>
        <Change label="Now">{fix.before}</Change>
        <Change label="Fixed" good>
          {fix.after}
        </Change>
        {fix.proof && (
          <span className="text-xs text-muted-foreground">
            From {fix.proof.from}: “{fix.proof.quote}”
          </span>
        )}
      </>
    );
  }
  if (fix.kind === "lines") {
    return (
      <>
        <span className="text-xs text-muted-foreground">{fix.flag}</span>
        {fix.from.map((line) => (
          <Change key={line} label="Out">
            {line}
          </Change>
        ))}
        {fix.to.map((line) => (
          <Change key={line} label="In" good>
            {line}
          </Change>
        ))}
      </>
    );
  }
  if (fix.kind === "term") {
    return (
      <>
        <span className="text-sm">
          <span className="font-semibold">{fix.term}</span>
          <span className="text-muted-foreground"> goes in {fix.group}</span>
        </span>
        <span className="text-xs text-muted-foreground">Your CV shows: “{fix.proof}”</span>
      </>
    );
  }
  return null;
}

/** One suggestion you decided on, in a line. */
const decidedLine = (fix: DraftFix) => {
  if (fix.kind === "words") return fix.after;
  if (fix.kind === "lines") return `Other ${fix.entry} lines`;
  if (fix.kind === "term") return `${fix.term} in ${fix.group}`;
  return fix.kind === "leave" ? fix.flag : "";
};

const isCleared = (fix: DraftFix) => fix.kind === "leave" && !!fix.cleared;

function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">
        {title}
        <span className="font-normal text-muted-foreground"> · {hint}</span>
      </h3>
      {children}
    </div>
  );
}

/** What you decided, each with a way back. */
function Decided({ rows, disabled, undo }: { rows: { fix: DraftFix; i: number }[]; disabled: boolean; undo: (i: number) => void }) {
  return (
    <ul className="grid gap-1.5 text-sm text-muted-foreground">
      {rows.map(({ fix, i }) => (
        <li key={i} className="flex items-start justify-between gap-2">
          <span className="min-w-0 break-words">{decidedLine(fix)}</span>
          <Button variant="ghost" size="xs" disabled={disabled} onClick={() => undo(i)} className="shrink-0">
            <Undo2 aria-hidden="true" />
            Undo
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** The suggestions, to tick and apply. Once applied it follows you to the new draft. */
export function FixesPanel({ draftId, latestId, fixes, open, busy }: { draftId: number; latestId: number; fixes: DraftFixes; open: boolean; busy: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [applied, setApplied] = useState(false);
  const [ticked, setTicked] = useState(() => new Set(fixes.items.flatMap((f, i) => (f.kind === "words" || f.kind === "lines" ? [i] : []))));
  const panel = useRef<HTMLDivElement>(null);

  // The notification links here, but the page streams in after the browser looks for #fixes.
  useEffect(() => {
    if (location.hash === "#fixes") panel.current?.scrollIntoView();
  }, []);

  useEffect(() => {
    if (applied && latestId !== draftId) router.push(`/review/${latestId}`);
  }, [applied, latestId, draftId, router]);

  if (!open && !applied) return null;

  const rows = fixes.items.map((fix, i) => ({ fix, i }));
  // Your ticks stay put while you decline, so Undo brings a suggestion back as it was.
  const picks = [...ticked].filter((i) => !fixes.items[i]?.declined);
  const decide = (i: number, declined: boolean) => start(() => declineFix(draftId, i, declined));
  const settle = (i: number, cleared: boolean) => start(() => clearFlag(draftId, i, cleared));
  const toggle = (i: number) =>
    setTicked((was) => {
      const next = new Set(was);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  const apply = () =>
    start(async () => {
      await applyDraftFixes(draftId, picks);
      setApplied(true);
      runsChanged();
    });

  const list = (kinds: DraftFix["kind"][]) => (
    <ul className="grid gap-2">
      {rows
        .filter((r) => kinds.includes(r.fix.kind) && !r.fix.declined)
        .map(({ fix, i }) => (
          <li key={i} className="grid gap-2 rounded-lg bg-muted/30 p-3 transition-colors hover:bg-muted/50 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="grid cursor-pointer grid-cols-[16px_minmax(0,1fr)] gap-3">
              <Checkbox checked={ticked.has(i)} onCheckedChange={() => toggle(i)} disabled={busy || pending} className="mt-0.5" />
              <span className="grid min-w-0 gap-1.5">
                <FixBody fix={fix} />
              </span>
            </label>
            <Button variant="ghost" size="xs" disabled={busy || pending} onClick={() => decide(i, true)} className="justify-self-end">
              <X aria-hidden="true" />
              Decline
            </Button>
          </li>
        ))}
    </ul>
  );
  const has = (...kinds: DraftFix["kind"][]) => fixes.items.some((f) => kinds.includes(f.kind) && !f.declined && !isCleared(f));
  const declined = rows.filter((r) => r.fix.declined);
  const cleared = rows.filter((r) => isCleared(r.fix));

  return (
    <div id="fixes" ref={panel} className="scroll-mt-6">
      <Panel
        title="Suggested fixes"
        description="Nothing changes until you apply. Applying is free: it makes a new draft and keeps this one."
        action={
          has("words", "lines", "term") && (
            <Gated feature="draft" label="Apply fixes">
              <Button disabled={!picks.length || busy || pending} onClick={apply} className={MAIN}>
                <Wand2 className={busy ? "animate-pulse" : ""} aria-hidden="true" />
                {busy ? "Applying…" : `Apply ${plural(picks.length, "fix", "fixes")}`}
              </Button>
            </Gated>
          )
        }
      >
        <div className="grid gap-4">
          {has("words") && (
            <Group title="Words" hint="In the letter and the answers">
              {list(["words"])}
            </Group>
          )}
          {has("lines") && (
            <Group title="CV lines" hint="Other lines of your CV">
              {list(["lines"])}
            </Group>
          )}
          {has("term") && (
            <Group title="Terms you have under another name" hint="Added to this job's CV only. Tick what you'd defend in an interview">
              {list(["term"])}
              <p className="mt-2 text-xs text-muted-foreground">A longer skills row can push the CV past one page. If it does, the app cuts a line, and the new draft says which.</p>
            </Group>
          )}
          {has("gap", "leave") && (
            <Group title="Staying as they are" hint="Real gaps, and flags that need no change">
              <ul className="grid gap-1.5 text-sm text-muted-foreground">
                {rows.map(({ fix, i }) =>
                  (fix.kind === "gap" || fix.kind === "leave") && !isCleared(fix) ? (
                    <li key={i} className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words">
                        <span className="font-medium text-foreground">{fix.kind === "gap" ? fix.term : fix.flag}</span>: {fix.why}
                      </span>
                      {fix.kind === "leave" && (
                        <Button variant="ghost" size="xs" disabled={busy || pending} onClick={() => settle(i, true)} className="shrink-0">
                          <Check aria-hidden="true" />
                          Agree, clear it
                        </Button>
                      )}
                    </li>
                  ) : null,
                )}
              </ul>
            </Group>
          )}
          {declined.length > 0 && (
            <Group title="Declined" hint="Not applied, and not suggested again">
              <Decided rows={declined} disabled={busy || pending} undo={(i) => decide(i, false)} />
            </Group>
          )}
          {cleared.length > 0 && (
            <Group title="Flags you cleared" hint="Off this draft and any made from it">
              <Decided rows={cleared} disabled={busy || pending} undo={(i) => settle(i, false)} />
            </Group>
          )}
          {!fixes.items.length && !fixes.rejected && <p className="text-sm text-muted-foreground">Claude had nothing to suggest for these flags.</p>}
          {fixes.thrown?.length ? (
            <Group title="Thrown out by the checks" hint="Claude suggested these, and they broke a rule">
              <ul className="grid gap-1.5 text-sm text-muted-foreground">
                {fixes.thrown.map((t, i) => (
                  <li key={i} className="break-words">
                    <span className="font-medium text-foreground">{t.why}</span>
                    <span className="block text-xs">{t.what}</span>
                  </li>
                ))}
              </ul>
            </Group>
          ) : (
            fixes.rejected > 0 && <p className="text-sm text-muted-foreground">The checks threw out {plural(fixes.rejected, "suggestion")} that broke a rule.</p>
          )}
        </div>
      </Panel>
    </div>
  );
}
