"use client";

import { AppWindow, BadgeCheck, ClipboardPaste, Mail, MailSearch, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useState, useTransition } from "react";
import { findEmail, getEmailResult, pasteEmail, removeEmail, showFinder } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ToneBadge } from "./bits";
import { Reveal } from "./contact-buttons";
import { CopyButton } from "./copy-button";
import { runsChanged } from "./live-runs";

export interface EmailState {
  contactId: number;
  email: string | null;
  status: string | null;
  from: "mailmeteor" | "you" | null;
  /** Mailmeteor waits in the apply browser for you to press Find. */
  waiting: boolean;
  /** An email run for this person queued or running. */
  busy: "find" | "read" | null;
  /** How the last email run ended, when it's newer than the address: what to do next, or what went wrong. */
  note: { text: string; failed: boolean } | null;
  /** The company's site, to say when an address isn't at it. */
  website: string | null;
}

const brand = "bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110";

/** An address you found yourself, pasted, and whether Mailmeteor marked it valid. */
function PasteForm({ contactId }: { contactId: number }) {
  const [address, setAddress] = useState("");
  const [valid, setValid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-2.5">
      <div className="grid gap-1.5">
        <Label htmlFor={`paste-${contactId}`}>Their address</Label>
        <Input id={`paste-${contactId}`} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="name@company.com" inputMode="email" autoComplete="off" />
      </div>
      <Label className="flex items-center gap-2 font-normal">
        <Checkbox checked={valid} onCheckedChange={(on) => setValid(on === true)} />
        Mailmeteor marked it Valid
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !address.trim()}
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                await pasteEmail(contactId, { address, valid });
              } catch {
                setError("That isn't an email address.");
              }
            })
          }
        >
          <ClipboardPaste aria-hidden="true" />
          Save it
        </Button>
        {error && <span className="text-xs text-(--tone-red-fg)">{error}</span>}
      </div>
    </div>
  );
}

/** A person's email address on their card: find it with Mailmeteor (you press Find), or paste it; then what it is. */
export function EmailPart({ state }: { state: EmailState }) {
  const { contactId, email, status, from, waiting, busy, note, website } = state;
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<unknown>) =>
    start(async () => {
      await fn();
      runsChanged();
    });
  const working = pending || !!busy;
  const domain = email?.split("@")[1] ?? "";
  const elsewhere = !!email && !!website && domain !== website && !domain.endsWith(`.${website}`);

  const findButton = (label: string, primary: boolean) => (
    <Gated feature="findEmail" label={label} size="sm">
      <Button size="sm" variant={primary ? "default" : "outline"} className={primary ? brand : undefined} disabled={working} onClick={() => act(() => findEmail(contactId))}>
        <MailSearch className={busy === "find" ? "animate-pulse" : undefined} aria-hidden="true" />
        {busy === "find" ? "Opening Mailmeteor…" : label}
      </Button>
    </Gated>
  );

  return (
    <div className="grid gap-2.5 rounded-lg bg-background/40 p-3 ring-1 ring-foreground/5">
      {email ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Mail className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium break-all">{email}</span>
            {status === "valid" ? (
              <ToneBadge tone="green">
                <BadgeCheck aria-hidden="true" />
                {from === "you" ? "You marked it valid" : "Verified by Mailmeteor"}
              </ToneBadge>
            ) : (
              <ToneBadge tone="orange" title="Only a verified address can be emailed: use LinkedIn for this person">
                <TriangleAlert aria-hidden="true" />
                Not verified{status && status !== "unverified" ? ` (${status})` : ""}: use LinkedIn
              </ToneBadge>
            )}
            {elsewhere && <ToneBadge tone="orange">Not at {website}</ToneBadge>}
          </div>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={email} />
            {findButton("Find again", false)}
            <Button size="sm" variant="ghost" disabled={working} onClick={() => act(() => removeEmail(contactId))}>
              <X aria-hidden="true" />
              Remove
            </Button>
          </div>
        </>
      ) : waiting ? (
        <>
          <p className="text-sm">
            Mailmeteor is open in your apply browser with their name typed in. Press <span className="font-semibold">FIND EMAIL</span> there, then come back:
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className={brand} disabled={working} onClick={() => act(() => getEmailResult(contactId))}>
              <BadgeCheck className={busy === "read" ? "animate-pulse" : undefined} aria-hidden="true" />
              {busy === "read" ? "Reading…" : "Get the result"}
            </Button>
            <Button size="sm" variant="outline" disabled={working} onClick={() => act(() => showFinder(contactId))}>
              <AppWindow aria-hidden="true" />
              Show the tab
            </Button>
            {findButton("Start over", false)}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {findButton(status === "not found" ? "Try again" : "Find their email", status !== "not found")}
          <span className="text-xs text-muted-foreground">
            {status === "not found" ? "Mailmeteor found no address last time." : "Free, with Mailmeteor: the app types their name, you press Find."}
          </span>
        </div>
      )}
      {note && (
        <p className={cn("flex items-start gap-1.5 text-xs", note.failed ? "text-(--tone-red-fg)" : "text-muted-foreground")}>
          {note.failed ? <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" /> : <RotateCcw className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
          {note.text}
        </p>
      )}
      {!email && (
        <Reveal label="Paste an address yourself">
          <PasteForm contactId={contactId} />
        </Reveal>
      )}
    </div>
  );
}
