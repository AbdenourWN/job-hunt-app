/** People to write to about an application you sent: the last contact search, what its checks kept and threw out. */
import { BadgeCheck, CircleHelp, ExternalLink, Globe, History, Mail, UserSearch, type LucideIcon } from "lucide-react";
import type { Contact, ContactSearch } from "@/db/contacts";
import type { Run } from "@/db/runs";
import type { ContactCheck, ContactKind } from "@/db/schema";
import { ago } from "@/lib/format";
import { CompanyAvatar, EmptyNote, Panel, stagger, ToneBadge, type Tone } from "./bits";
import { FindContactsButton, Reveal } from "./contact-buttons";
import { EmailPart, type EmailState } from "./email-part";
import { MessagesPart, WriteMessagesButton } from "./messages-part";
import { canEmail } from "@/db/contacts";
import { getDb } from "@/db/client";
import { sendStateOf } from "@/mail/outbox";
import type { SendView } from "./send-email";

/** A person's email as their card shows it, with their last email run: going, failed, or waiting on you. */
export function emailState(person: Contact, last: Run | undefined, website: string | null): EmailState {
  const going = last && (last.status === "queued" || last.status === "running");
  const ended = last && !going && last.finishedAt && (!person.emailAt || last.finishedAt > person.emailAt);
  const note =
    ended && last.status === "failed" ? { text: last.error ?? "That didn't work.", failed: true }
    : ended && last.kind === "email-read" && person.finderTab && last.summary ? { text: last.summary, failed: false }
    : null;
  return {
    contactId: person.id,
    email: person.email,
    status: person.emailStatus,
    from: person.emailFrom,
    waiting: !!person.finderTab,
    busy: going ? (last.kind === "email-read" ? "read" : "find") : null,
    note,
    website,
  };
}

const KINDS: Record<ContactKind, { label: string; tone: Tone }> = {
  recruiter: { label: "Recruiter", tone: "violet" },
  "hiring manager": { label: "Hiring manager", tone: "blue" },
  "team member": { label: "On the team", tone: "gray" },
};

const CHECKS: Record<ContactCheck, { label: string; tone: Tone; icon: LucideIcon }> = {
  page: { label: "Name on the page it came from", tone: "green", icon: BadgeCheck },
  posting: { label: "Named in the posting", tone: "green", icon: BadgeCheck },
  linkedin: { label: "LinkedIn only: open it to confirm", tone: "orange", icon: CircleHelp },
  github: { label: "Public member of its GitHub", tone: "green", icon: BadgeCheck },
};

export function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
      {children}
      <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  );
}

/** What this person's Send button needs, with its times as words. */
function sendView(person: Contact): SendView {
  const s = sendStateOf(getDb(), person);
  return { from: s.from, emailed: s.emailed && { when: ago(s.emailed.sentAt), replied: s.emailed.repliedAt ? ago(s.emailed.repliedAt) : null }, attachment: s.attachment, left: s.left };
}

/** One person's card. `atCompany`: found at a company you track, where a "hiring manager" is whoever leads the work. */
export function Person({ person, index, email, atCompany = false }: { person: Contact; index: number; email: EmailState; atCompany?: boolean }) {
  const kind = atCompany && person.kind === "hiring manager" ? { label: "Leader", tone: "blue" as const } : KINDS[person.kind];
  const check = CHECKS[person.check];
  return (
    <li className="grid animate-rise content-start gap-2.5 rounded-xl bg-muted/30 p-3.5 ring-1 ring-foreground/5 transition-shadow hover:ring-primary/25" style={stagger(index)}>
      <div className="flex items-start gap-3">
        <CompanyAvatar company={person.name} />
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-semibold">{person.name}</p>
          <p className="text-[13px] text-muted-foreground">{person.role}</p>
        </div>
        <ToneBadge tone={kind.tone}>{kind.label}</ToneBadge>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <ToneBadge tone={check.tone}>
          <check.icon aria-hidden="true" />
          {check.label}
        </ToneBadge>
        {person.mayHaveLeft && (
          <ToneBadge tone="orange" title="Claude's source may be old: check they still work there">
            <History aria-hidden="true" />
            May have moved on
          </ToneBadge>
        )}
      </div>
      {person.about && <p className="text-sm text-muted-foreground">{person.about}</p>}
      {person.why && <p className="text-sm text-foreground/90">{person.why}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!person.githubUrl && <Out href={person.sourceUrl}>Where it was found</Out>}
        {person.githubUrl && <Out href={person.githubUrl}>Their GitHub profile</Out>}
        {person.linkedinUrl && <Out href={person.linkedinUrl}>Their LinkedIn profile</Out>}
      </div>
      <EmailPart state={email} />
      {person.messages && (
        // Keyed by when they were written or edited: new texts start the editor again.
        <MessagesPart
          key={person.messages.editedAt ?? person.messages.writtenAt}
          contactId={person.id}
          messages={person.messages}
          to={canEmail(person) ? { name: person.name, address: person.email! } : null}
          send={sendView(person)}
          linkedinUrl={person.linkedinUrl}
        />
      )}
    </li>
  );
}

/** Write messages for everyone on this application or at this company, with its price; once written, Write them again. */
export function MessagesBar({ jobId, companyId, people, writing, cost }: { jobId?: number; companyId?: number; people: Contact[]; writing: boolean; cost: string }) {
  const written = people.some((p) => p.messages);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-(--tone-violet-bg)/40 p-3 ring-1 ring-foreground/5">
      <p className="max-w-xl text-sm text-foreground/90">
        {writing ? "Writing to them now: it takes about a minute." : written ? "Their messages are on their cards: read and edit them before you send." : `One request writes an email, a LinkedIn note and a LinkedIn message for each of them, from your CV and ${companyId ? "what the research found about the company" : "the posting"}.`}
      </p>
      <WriteMessagesButton jobId={jobId} companyId={companyId} busy={writing} again={written} cost={cost} />
    </div>
  );
}

function Results({ jobId, company, search, people, peer, emailRuns, writing, messageCost }: { jobId: number; company: string; peer: string; search: ContactSearch; people: Contact[]; emailRuns: Map<number, Run>; writing: boolean; messageCost: string }) {
  const linkedInSearch = (words: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${company} ${words}`)}`;
  return (
    <div className="grid gap-4">
      {people.length > 0 && <MessagesBar jobId={jobId} people={people} writing={writing} cost={messageCost} />}
      {people.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {people.map((p, i) => (
            <Person key={p.id} person={p} index={i} email={emailState(p, emailRuns.get(p.id), search.website)} />
          ))}
        </ul>
      ) : (
        <EmptyNote title="Nobody the app could confirm" icon={UserSearch}>
          Large companies rarely name their recruiters outside LinkedIn. Search LinkedIn yourself below.
        </EmptyNote>
      )}

      <div className="grid gap-2 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <Globe className="size-4 text-muted-foreground" aria-hidden="true" />
          {search.website ? (
            <>
              <Out href={`https://${search.website}/`}>{search.website}</Out>
              <span className="text-xs text-muted-foreground">{search.websiteChecked ? "its home page names the company" : "not confirmed: its home page doesn't name the company"}</span>
            </>
          ) : (
            <span className="text-muted-foreground">No company site found</span>
          )}
        </p>
        {search.emails.length > 0 && (
          <p className="flex flex-wrap items-center gap-2">
            <Mail className="size-4 text-muted-foreground" aria-hidden="true" />
            {search.emails.map((e) => (
              <span key={e.address} className="inline-flex items-center gap-2">
                <span className="font-medium">{e.address}</span>
                <Out href={e.sourceUrl}>published here</Out>
              </span>
            ))}
          </p>
        )}
        <p className="flex flex-wrap items-center gap-2">
          <UserSearch className="size-4 text-muted-foreground" aria-hidden="true" />
          <Out href={linkedInSearch("recruiter")}>Its recruiters on LinkedIn</Out>
          <Out href={linkedInSearch(peer)}>People in your field on LinkedIn</Out>
          <span className="text-xs text-muted-foreground">opens in your browser, as you; the app never opens LinkedIn</span>
        </p>
      </div>

      <div className="grid gap-1">
        {search.thrown.length > 0 && (
          <Reveal label={`Thrown out by the checks (${search.thrown.length})`}>
            <ul className="grid gap-1">
              {search.thrown.map((t, i) => (
                <li key={i}>
                  <span className="font-medium">{t.what}</span>: {t.why}
                </li>
              ))}
            </ul>
          </Reveal>
        )}
        {search.notes && <Reveal label="Claude's notes on the search">{search.notes}</Reveal>}
      </div>
      <p className="text-xs text-muted-foreground">Searched {ago(search.createdAt)}. Deleted if the application is rejected.</p>
    </div>
  );
}

/** The panel under an application: Find a contact, then who it found. Not shown for a rejected application. */
export function ContactsPanel({
  jobId,
  company,
  peer,
  found,
  busy,
  cost,
  emailRuns,
  writing,
  messageCost,
}: {
  jobId: number;
  company: string;
  /** The words that find people in your field. */
  peer: string;
  found: { search: ContactSearch; people: Contact[] } | null;
  busy: boolean;
  cost: string;
  emailRuns: Map<number, Run>;
  /** Messages being written for this application. */
  writing: boolean;
  messageCost: string;
}) {
  return (
    <div id="contacts" className="scroll-mt-6">
      <Panel
        title="People to write to"
        description="A recruiter, the hiring manager or a leader, and people on the team: from the company's team page, its public GitHub members (for software), then a web search. The app keeps a name only when it finds it where it was seen. Nothing goes out unless you press Send and confirm."
        action={<FindContactsButton jobId={jobId} busy={busy} again={!!found} cost={cost} />}
      >
        {found ? (
          <Results peer={peer} jobId={jobId} company={company} search={found.search} people={found.people} emailRuns={emailRuns} writing={writing} messageCost={messageCost} />
        ) : (
          <EmptyNote title={busy ? "Searching the web…" : "No search yet"} icon={UserSearch}>
            {busy ? "It takes 1 to 2 minutes. You can leave this page; a notification tells you when it's done." : `Find a contact looks at the company's team page, then searches the web for a recruiter, the hiring manager and people on the team (${cost}, 1 to 2 minutes).`}
          </EmptyNote>
        )}
      </Panel>
    </div>
  );
}
