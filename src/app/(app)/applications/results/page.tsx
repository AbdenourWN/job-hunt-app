import { ArrowLeft, Scale, Send } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyNote, PageHeader, PageLoading, Panel, stagger } from "@/components/bits";
import { ListLink } from "@/components/list-memory";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QUIET_DAYS } from "@/db/applications";
import { getDb } from "@/db/client";
import { FEW_REPLIES, likelyRange, OUTCOMES, results, standsOut, type Outcome, type ResultGroup, type StandOut } from "@/db/results";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEKS = QUIET_DAYS / 7;

export default function ResultsPage() {
  return (
    <Suspense fallback={<PageLoading title="What gets replies" />}>
      <Body />
    </Suspense>
  );
}

const LOOK: Record<Outcome, { label: string; about: string; fill: string }> = {
  replied: { label: "Replied", about: "a person wrote back, even if they said no later", fill: "bg-(--series-3)" },
  rejected: { label: "Rejected", about: "a no, and nothing before it", fill: "bg-(--series-2)" },
  silent: { label: "No answer", about: `nothing after ${WEEKS} weeks`, fill: "bg-muted-foreground/45" },
  waiting: { label: "Waiting", about: `nothing yet, sent less than ${WEEKS} weeks ago`, fill: "border border-muted-foreground/50 bg-transparent" },
};

const percent = (x: number) => `${Math.round(x * 100)}%`;
const outOf = (hits: number, of: number) => `${hits} of ${of} (${percent(hits / of)})`;

/** A group's outcomes as one bar: the columns beside it say the numbers. */
function Bar({ group }: { group: ResultGroup }) {
  return (
    <div className="flex h-3 w-full min-w-40 gap-0.5" role="img" aria-label={OUTCOMES.filter((o) => group.outcomes[o]).map((o) => `${LOOK[o].label}: ${group.outcomes[o]}`).join(", ")}>
      {OUTCOMES.filter((o) => group.outcomes[o]).map((o) => (
        <span key={o} title={`${LOOK[o].label}: ${group.outcomes[o]}`} className={cn("min-w-1 rounded-[3px]", LOOK[o].fill)} style={{ flexGrow: group.outcomes[o], flexBasis: 0 }} />
      ))}
    </div>
  );
}

const gap = (s: StandOut, what: string) => `“${s.group.label}” is ${what} ${s.more ? "more" : "less"} often than the rest: ${outOf(s.hits, s.of)} against ${outOf(s.restHits, s.restOf)}. Luck alone rarely gives a gap this big.`;

/** What the numbers do and don't show, in words. */
function Verdict({ groups }: { groups: ResultGroup[] }) {
  const old = groups.reduce((n, g) => n + g.old.sent, 0);
  const replies = groups.reduce((n, g) => n + g.old.replied, 0);
  const reply = standsOut(groups, "replied");
  const rejected = standsOut(groups, "rejected");
  const silent = rejected ? rejected.of - rejected.hits - rejected.group.old.replied : 0;
  const lines = [
    groups.length < 2
      ? `All of them are “${groups[0].label}”, so there is nothing to compare yet.`
      : reply
        ? gap(reply, "answered")
        : replies < FEW_REPLIES
          ? `Replies: ${replies} from ${plural(old, "application")} sent ${WEEKS} weeks ago or more. That's too few to say what gets them.`
          : "Replies: no group stands out. The gaps are small enough to be luck.",
    ...(rejected ? [`${gap(rejected, "rejected")}${!rejected.more && !(reply?.more && reply.group.id === rejected.group.id) ? ` That isn't more replies, though: ${silent} of those ${rejected.of} got no answer at all.` : ""}`] : []),
  ];
  return (
    <div className="flex gap-3 rounded-xl border border-(--brand-1)/25 bg-(--glow) p-3.5 text-sm leading-relaxed">
      <Scale className="mt-0.5 size-4 shrink-0 text-(--brand-2)" aria-hidden="true" />
      <div className="grid gap-1.5">
        {lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
    </div>
  );
}

function Comparison({ title, description, head, groups }: { title: string; description: string; head: string; groups: ResultGroup[] }) {
  return (
    <Panel title={title} description={description}>
      <div className="grid gap-4">
        <Verdict groups={groups} />
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-48">{head}</TableHead>
              <TableHead className="w-16 text-right">Sent</TableHead>
              {OUTCOMES.map((o) => (
                <TableHead key={o} className="w-24 text-right">
                  {LOOK[o].label}
                </TableHead>
              ))}
              <TableHead className="pl-6">Share</TableHead>
              <TableHead className="w-52 text-right">Reply rate, {WEEKS}+ weeks old</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g, i) => {
              const [low, high] = likelyRange(g.old.replied, g.old.sent);
              return (
                <TableRow key={g.id} className="animate-rise" style={stagger(i)}>
                  <TableHead scope="row" className="font-medium text-foreground">
                    {g.label}
                  </TableHead>
                  <TableCell className="text-right font-medium tabular-nums">{g.sent}</TableCell>
                  {OUTCOMES.map((o) => (
                    <TableCell key={o} className={cn("text-right tabular-nums", !g.outcomes[o] && "text-muted-foreground")}>
                      {g.outcomes[o]}
                      {o === "replied" && g.interviews > 0 && <span className="block text-xs text-muted-foreground">{plural(g.interviews, "interview")}</span>}
                    </TableCell>
                  ))}
                  <TableCell className="pl-6">
                    <Bar group={g} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {g.old.sent ? (
                      <>
                        {outOf(g.old.replied, g.old.sent)}
                        <span className="block text-xs text-muted-foreground">
                          likely between {percent(low)} and {percent(high)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Too early</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

async function Body() {
  await connection();
  const r = results(getDb());
  return (
    <>
      <ListLink href="/applications" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Applications
      </ListLink>
      <PageHeader
        title="What gets replies"
        description={`Your ${plural(r.sent, "sent application")}, compared. A difference is only called one when luck is an unlikely explanation. Nothing here uses the AI.`}
      />
      {r.sent ? (
        <>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground" aria-label="What each outcome means">
            {OUTCOMES.map((o) => (
              <li key={o} className="flex items-center gap-2">
                <span className={cn("size-3 rounded-[3px]", LOOK[o].fill)} aria-hidden="true" />
                <span>
                  <span className="font-medium text-foreground">{LOOK[o].label}</span>: {LOOK[o].about}
                </span>
              </li>
            ))}
          </ul>
          <Comparison
            title="By CV"
            description="The draft you had when you sent it. Tailored and other CVs went to different jobs in different weeks, so a gap here can come from the jobs too."
            head="CV"
            groups={r.byCv}
          />
          <Comparison title="By fit score" description="The score the fit check gave the job." head="Score" groups={r.byScore} />
        </>
      ) : (
        <EmptyNote title="Nothing sent yet" icon={Send}>
          Once you&apos;ve sent applications and moved them along, this page compares what got answers.
        </EmptyNote>
      )}
    </>
  );
}
