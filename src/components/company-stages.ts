/** How the screens show a company's stage and sponsor status. Used by server and client parts alike. */
import { BadgeCheck, Building, Building2, CalendarClock, CircleHelp, CircleX, Clock, Code2, FileSearch, MessageCircle, Plane, Rocket, Search, Send, Users, type LucideIcon } from "lucide-react";
import { isRegisterCountry, type CompanySize, type CompanySource, type CompanySponsor, type CompanyStage, type DevTeam, type RegisterCountry } from "@/db/schema";
import type { Tone } from "./bits";

export const COMPANY_STAGE_INFO: Record<CompanyStage, { label: string; tone: Tone; icon: LucideIcon; hint: string }> = {
  found: { label: "Found", tone: "blue", icon: Search, hint: "new, to look at" },
  researched: { label: "Researched", tone: "violet", icon: FileSearch, hint: "you know what they do" },
  people: { label: "People found", tone: "violet", icon: Users, hint: "someone to write to" },
  contacted: { label: "Contacted", tone: "orange", icon: Send, hint: "you wrote to them" },
  replied: { label: "Replied", tone: "green", icon: MessageCircle, hint: "they wrote back" },
  interview: { label: "Interview", tone: "green", icon: CalendarClock, hint: "talks going" },
  later: { label: "Not now", tone: "gray", icon: Clock, hint: "maybe later" },
  no: { label: "Not a fit", tone: "red", icon: CircleX, hint: "put aside" },
};

export const COMPANY_SIZE_INFO: Record<CompanySize, { label: string; hint: string; icon: LucideIcon }> = {
  startup: { label: "Startup", hint: "A young company of under about 100 people", icon: Rocket },
  mid: { label: "Mid-size", hint: "Up to about 1,000 people, or an older small firm", icon: Building },
  large: { label: "Big company", hint: "Over about 1,000 people", icon: Building2 },
};

export const COMPANY_SOURCE_INFO: Record<CompanySource, string> = { jobs: "From your jobs", register: "From the register", ai: "Named by the AI", web: "From a web search" };

const REGISTER_SHORT: Record<RegisterCountry, string> = { nl: "IND register", gb: "Home Office register" };

export function sponsorInfo(sponsor: CompanySponsor, country: string | null): { label: string; tone: Tone; icon: LucideIcon } {
  if (sponsor === "register") return { label: country && isRegisterCountry(country) ? `On the ${REGISTER_SHORT[country]}` : "On a sponsor register", tone: "green", icon: BadgeCheck };
  if (sponsor === "similar") return { label: "Similar name on the register", tone: "orange", icon: CircleHelp };
  if (sponsor === "likely") return { label: "Likely sponsors: its site says so", tone: "blue", icon: Plane };
  return { label: "Sponsorship unknown", tone: "gray", icon: CircleHelp };
}

export const DEV_INFO: Record<DevTeam, { label: string; tone: Tone }> = {
  yes: { label: "Hires in your field", tone: "green" },
  likely: { label: "Likely hires in your field", tone: "blue" },
  no: { label: "Not in your field", tone: "red" },
  unknown: { label: "Your field: unknown", tone: "gray" },
};
export const DEV_ICON = Code2;
