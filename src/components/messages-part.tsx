"use client";

import { Handshake, Mail, MessageSquareText, PenLine, Save, TriangleAlert, UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { editMessages, writeCompanyMessages, writeMessages } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ContactMessages } from "@/db/schema";
import { cn } from "@/lib/utils";
import { ToneBadge } from "./bits";
import { CopyButton } from "./copy-button";
import { runsChanged } from "./live-runs";
import { SendEmail, type SendView } from "./send-email";

// The same limits the checks use (src/contacts/message.ts), for the counters.
const NOTE_CHARS = 200;
const EMAIL_WORDS = 150;
const FOLLOW_UP_WORDS = 90;
const REFERRAL_WORDS = 70;
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Write messages (or write them again) for everyone on this application. */
export function WriteMessagesButton({ jobId, companyId, busy, again, cost }: { jobId?: number; companyId?: number; busy: boolean; again: boolean; cost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="messages" label="Write messages">
      <Button
        variant={again ? "outline" : "default"}
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            if (companyId) await writeCompanyMessages(companyId);
            else if (jobId) await writeMessages(jobId);
            runsChanged();
          })
        }
        className={again ? undefined : "bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"}
      >
        <PenLine className={busy ? "animate-pulse" : undefined} aria-hidden="true" />
        {busy ? "Writing…" : again ? "Write them again" : "Write messages"}
        {!busy && <span className={cn("text-xs font-normal", again ? "text-muted-foreground" : "opacity-80")}>{cost}</span>}
      </Button>
    </Gated>
  );
}

function Counter({ value, limit, unit }: { value: number; limit: number; unit: string }) {
  return <span className={cn("text-xs tabular-nums", value > limit ? "font-medium text-(--tone-red-fg)" : "text-muted-foreground")}>{`${value} / ${limit} ${unit}`}</span>;
}

/**
 * A person's texts, to read and edit: the email (sent from the app after a confirm dialog, only to a verified
 * address), the LinkedIn note and message, which you copy and send yourself, and a team member's referral ask, for
 * after they reply. Save runs the checks again.
 */
export function MessagesPart({ contactId, messages, to, send, linkedinUrl }: { contactId: number; messages: ContactMessages; to: { name: string; address: string } | null; send: SendView; linkedinUrl: string | null }) {
  const saved = { subject: messages.subject, email: messages.email, note: messages.note, followUp: messages.followUp, referral: messages.referral ?? "" };
  const [texts, setTexts] = useState(saved);
  const [pending, start] = useTransition();
  const changed = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => texts[k] !== saved[k]);
  // Only a team member has one: the tab shows when Claude wrote it.
  const hasReferral = !!saved.referral;
  const set = (key: keyof typeof texts) => (e: { target: { value: string } }) => setTexts((t) => ({ ...t, [key]: e.target.value }));
  const id = (key: string) => `${key}-${contactId}`;

  return (
    <div className="grid gap-3 rounded-lg bg-background/40 p-3 ring-1 ring-foreground/5">
      {messages.flags.length > 0 && (
        <ul className="grid gap-1">
          {messages.flags.map((f, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-(--tone-orange-fg)" title={f.evidence ?? undefined}>
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              {f.label}
            </li>
          ))}
        </ul>
      )}
      <Tabs defaultValue="email">
        <TabsList className="p-1 group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="email" className="h-8 gap-1.5 px-3">
            <Mail aria-hidden="true" />
            Email
          </TabsTrigger>
          <TabsTrigger value="note" className="h-8 gap-1.5 px-3">
            <UserPlus aria-hidden="true" />
            Note
          </TabsTrigger>
          <TabsTrigger value="followUp" className="h-8 gap-1.5 px-3">
            <MessageSquareText aria-hidden="true" />
            After they accept
          </TabsTrigger>
          {hasReferral && (
            <TabsTrigger value="referral" className="h-8 gap-1.5 px-3">
              <Handshake aria-hidden="true" />
              Referral ask
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="email" className="grid gap-2 pt-1">
          <Label htmlFor={id("subject")}>Subject</Label>
          <Input id={id("subject")} value={texts.subject} onChange={set("subject")} />
          <Textarea id={id("email")} aria-label="Email" value={texts.email} onChange={set("email")} rows={8} className="leading-relaxed" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Counter value={words(texts.email)} limit={EMAIL_WORDS} unit="words" />
            {to ? (
              <ToneBadge tone="green">Verified address: {to.address}</ToneBadge>
            ) : (
              <span className="text-xs text-muted-foreground">No verified address: don&apos;t email this one, use LinkedIn.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {to && <SendEmail contactId={contactId} to={to} subject={saved.subject} text={saved.email} view={send} changed={changed} flagged={messages.flags.length} />}
            <CopyButton text={texts.subject} label="Copy the subject" />
            <CopyButton text={texts.email} label="Copy the email" />
          </div>
        </TabsContent>
        <TabsContent value="note" className="grid gap-2 pt-1">
          <Textarea id={id("note")} aria-label="LinkedIn connection note" value={texts.note} onChange={set("note")} rows={4} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Counter value={texts.note.length} limit={NOTE_CHARS} unit="characters" />
            <span className="text-xs text-muted-foreground">With a free account you get 3 notes a month: most requests go without one.</span>
          </div>
        </TabsContent>
        <TabsContent value="followUp" className="grid gap-2 pt-1">
          <Textarea id={id("followUp")} aria-label="LinkedIn message for after they accept" value={texts.followUp} onChange={set("followUp")} rows={5} />
          <Counter value={words(texts.followUp)} limit={FOLLOW_UP_WORDS} unit="words" />
        </TabsContent>
        {hasReferral && (
          <TabsContent value="referral" className="grid gap-2 pt-1">
            <Textarea id={id("referral")} aria-label="Referral ask, for after they reply" value={texts.referral} onChange={set("referral")} rows={5} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Counter value={words(texts.referral)} limit={REFERRAL_WORDS} unit="words" />
              <span className="text-xs text-muted-foreground">Send it only after they reply, with a line about what they said.</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={texts.referral} label="Copy the referral ask" />
            </div>
          </TabsContent>
        )}
      </Tabs>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={changed ? "default" : "outline"} className={changed ? "bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110" : undefined} disabled={!changed || pending} onClick={() => start(() => editMessages(contactId, hasReferral ? texts : { ...texts, referral: undefined }))}>
          <Save aria-hidden="true" />
          {pending ? "Saving…" : changed ? "Save changes" : "Saved"}
        </Button>
        <CopyButton text={texts.note} label="Copy the note" />
        <CopyButton text={texts.followUp} label="Copy the message" />
        {linkedinUrl && (
          <a href={linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">
            Open their profile
          </a>
        )}
        <span className="text-xs text-muted-foreground">{messages.editedAt ? "Edited by you" : "Claude's words: read them before you send"}</span>
      </div>
    </div>
  );
}
