import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { NextStep, NextUp } from "@/companies/next";
import { countryName } from "@/lib/places";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CompanyAvatar, Panel, ScoreRing, stagger, ToneBadge } from "./bits";
import { FindPeopleButton, ResearchAgainButton } from "./company-parts";
import { COMPANY_SIZE_INFO, sponsorInfo } from "./company-stages";
import { buttonVariants } from "./ui/button";

/** What each step asks of you; `do` is the button for a step you take on the company's own page. */
const STEPS: Record<NextStep, { say: (person: string) => string; do?: string }> = {
  reply: { say: () => "They wrote back. Answer them.", do: "Open" },
  "follow-up": { say: () => "No answer yet. A short follow-up is due.", do: "Follow up" },
  send: { say: (p) => `Your message to ${p} is written and the address is verified.`, do: "Read and send" },
  email: { say: (p) => `Your message to ${p} is written. Find their email, or send it on LinkedIn.`, do: "Find their email" },
  message: { say: (p) => `${p} works there. Write your message.`, do: "Write to them" },
  linkedin: { say: () => "The search found nobody. Look on LinkedIn yourself.", do: "Look for someone" },
  people: { say: () => "Find someone there to write to." },
  research: { say: () => "Find out what they do and whether they hire people like you." },
};

/** "Write to these next": the companies most worth your time now, best first, each with its one next step. */
export function NextUpPanel({ list, visa, researchCost, peopleCost, researching, finding }: { list: NextUp[]; visa: boolean; researchCost: string; peopleCost: string; researching: number[]; finding: number[] }) {
  if (!list.length) return null;
  return (
    <Panel title="Write to these next" description="Your best chances now, each with its next step. Replies and follow-ups come first, then the best fit." flush className="pb-0">
      <ol className="grid divide-y divide-foreground/10 border-t border-foreground/10">
        {list.map(({ company, step, person }, i) => {
          const info = STEPS[step];
          const sponsor = sponsorInfo(company.sponsor, company.country);
          const size = company.size ? COMPANY_SIZE_INFO[company.size] : null;
          return (
            <li key={company.id} className="flex animate-rise flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5" style={stagger(i)}>
              {company.fit ? <ScoreRing score={company.fit.score} /> : <CompanyAvatar company={company.name} />}
              <div className="min-w-0 flex-[1_1_280px]">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <Link href={`/companies/${company.id}`} className="font-semibold outline-none hover:text-primary focus-visible:underline">
                    {company.name}
                  </Link>
                  <span className="text-[13px] text-muted-foreground">
                    {countryName(company.country)}
                    {step === "follow-up" ? ` · you wrote ${ago(company.updatedAt)}` : ""}
                  </span>
                </p>
                <p className="mt-0.5 text-sm text-foreground/85">{info.say(person ?? "")}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!!company.roleCount && (
                  <ToneBadge tone="green">
                    {company.roleCount} open {company.roleCount === 1 ? "role" : "roles"}
                  </ToneBadge>
                )}
                {visa && (company.sponsor === "register" || company.sponsor === "likely") && (
                  <ToneBadge tone={sponsor.tone}>
                    <sponsor.icon aria-hidden="true" />
                    {company.sponsor === "register" ? "Can sponsor" : "Likely sponsors"}
                  </ToneBadge>
                )}
                {size && <ToneBadge tone="gray">{size.label}</ToneBadge>}
              </div>
              <div className="ml-auto">
                {step === "research" ? (
                  <ResearchAgainButton id={company.id} done={false} busy={researching.includes(company.id)} cost={researchCost} />
                ) : step === "people" ? (
                  <FindPeopleButton id={company.id} again={false} busy={finding.includes(company.id)} cost={peopleCost} />
                ) : (
                  <Link href={`/companies/${company.id}#people`} className={cn(buttonVariants({ variant: i === 0 ? "default" : "outline", size: "lg" }), i === 0 && "bg-brand font-semibold text-primary-foreground hover:brightness-110")}>
                    {info.do}
                    <ArrowRight aria-hidden="true" />
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
