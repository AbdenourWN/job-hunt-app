/** People to write to at a company you track: its last people search, what the checks kept and threw out. */
import { Globe, UserSearch } from "lucide-react";
import type { Contact, ContactSearch } from "@/db/contacts";
import type { Run } from "@/db/runs";
import { ago } from "@/lib/format";
import { EmptyNote, Panel } from "./bits";
import { FindPeopleButton } from "./company-parts";
import { Reveal } from "./contact-buttons";
import { emailState, MessagesBar, Out, Person } from "./contacts-panel";

export function CompanyPeoplePanel({
  companyId,
  company,
  peer,
  found,
  busy,
  cost,
  emailRuns,
  writing,
  messageCost,
}: {
  companyId: number;
  company: string;
  /** The words that find people in your field. */
  peer: string;
  found: { search: ContactSearch; people: Contact[] } | null;
  busy: boolean;
  cost: string;
  emailRuns: Map<number, Run>;
  /** Messages being written for this company's people. */
  writing: boolean;
  messageCost: string;
}) {
  const linkedIn = (words: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${company} ${words}`)}`;
  return (
    <div id="people" className="scroll-mt-6">
      <Panel
        title="People to write to"
        description="A recruiter, whoever leads the work, and people in your field: from its team page, its public GitHub members (for software), then a web search. The app keeps a name only when it finds it where it was seen. Nothing goes out unless you press Send and confirm."
        action={<FindPeopleButton id={companyId} again={!!found} busy={busy} cost={cost} />}
      >
        {found ? (
          <div className="grid gap-4">
            {found.people.length > 0 && <MessagesBar companyId={companyId} people={found.people} writing={writing} cost={messageCost} />}
            {found.people.length ? (
              <ul className="grid gap-3 md:grid-cols-2">
                {found.people.map((p, i) => (
                  <Person key={p.id} person={p} index={i} atCompany email={emailState(p, emailRuns.get(p.id), found.search.website)} />
                ))}
              </ul>
            ) : (
              <EmptyNote title="Nobody the app could confirm" icon={UserSearch}>
                Search LinkedIn yourself below.
              </EmptyNote>
            )}
            <div className="grid gap-2 text-sm">
              {found.search.website && (
                <p className="flex flex-wrap items-center gap-2">
                  <Globe className="size-4 text-muted-foreground" aria-hidden="true" />
                  <Out href={`https://${found.search.website}/`}>{found.search.website}</Out>
                </p>
              )}
              {found.search.emails.length > 0 && (
                <p className="flex flex-wrap items-center gap-2">
                  {found.search.emails.map((e) => (
                    <span key={e.address} className="inline-flex items-center gap-2">
                      <span className="font-medium">{e.address}</span>
                      <Out href={e.sourceUrl}>published here</Out>
                    </span>
                  ))}
                </p>
              )}
              <p className="flex flex-wrap items-center gap-2">
                <UserSearch className="size-4 text-muted-foreground" aria-hidden="true" />
                <Out href={linkedIn("recruiter")}>Its recruiters on LinkedIn</Out>
                <Out href={linkedIn(peer)}>People in your field on LinkedIn</Out>
                <span className="text-xs text-muted-foreground">opens in your browser, as you; the app never opens LinkedIn</span>
              </p>
            </div>
            <div className="grid gap-1">
              {found.search.thrown.length > 0 && (
                <Reveal label={`Thrown out by the checks (${found.search.thrown.length})`}>
                  <ul className="grid gap-1">
                    {found.search.thrown.map((t, i) => (
                      <li key={i}>
                        <span className="font-medium">{t.what}</span>: {t.why}
                      </li>
                    ))}
                  </ul>
                </Reveal>
              )}
              {found.search.notes && <Reveal label="Claude's notes on the search">{found.search.notes}</Reveal>}
            </div>
            <p className="text-xs text-muted-foreground">Searched {ago(found.search.createdAt)}.</p>
          </div>
        ) : (
          <EmptyNote title={busy ? "Searching…" : "No search yet"} icon={UserSearch}>
            {busy ? "It takes 1 to 2 minutes a company. A notification tells you when it's done." : `Find people looks at its team page and GitHub, then searches the web (${cost}).`}
          </EmptyNote>
        )}
      </Panel>
    </div>
  );
}
