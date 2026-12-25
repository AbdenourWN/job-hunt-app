/** How the screens show an application's stage: its name, colour and icon. Used by server and client parts alike. */
import { CalendarClock, CircleX, MailCheck, MessageCircle, PartyPopper, Send, type LucideIcon } from "lucide-react";
import type { ApplicationStage } from "@/db/schema";
import type { Tone } from "./bits";

export const STAGE_INFO: Record<ApplicationStage, { label: string; tone: Tone; icon: LucideIcon }> = {
  sent: { label: "Sent", tone: "gray", icon: Send },
  applied: { label: "Applied", tone: "blue", icon: MailCheck },
  heard: { label: "Heard back", tone: "violet", icon: MessageCircle },
  interview: { label: "Interview", tone: "orange", icon: CalendarClock },
  offer: { label: "Offer", tone: "green", icon: PartyPopper },
  rejected: { label: "Rejected", tone: "red", icon: CircleX },
};
