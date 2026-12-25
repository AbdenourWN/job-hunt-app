"use client";

import { KeyRound, Loader2, Send, ShieldCheck, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { removeMailSender, saveMailSender, sendTestEmail } from "@/app/mail-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PRESETS, SENDER_PROVIDERS, type SenderProvider } from "@/mail/presets";
import { ExternalLink, ToneBadge } from "./bits";

/** The saved sender as the screen may see it: never the password. */
export interface SenderView {
  provider: SenderProvider;
  address: string;
  name: string;
  host: string;
  port: number;
  savedAt: string;
  tested: string | null;
}

const LABELS: Record<SenderProvider, string> = { gmail: PRESETS.gmail.name, icloud: PRESETS.icloud.name, fastmail: PRESETS.fastmail.name, yahoo: PRESETS.yahoo.name, other: "Another provider (SMTP)" };

/**
 * Your address and app password for sending. Save logs in to the server first (nothing is sent) and keeps them
 * only when that works. Once saved: a test to yourself, or remove.
 */
export function SenderSettings({ saved, defaultName }: { saved: SenderView | null; defaultName: string }) {
  const [v, setV] = useState({ provider: saved?.provider ?? ("gmail" as SenderProvider), address: saved?.address ?? "", name: saved?.name ?? defaultName, password: "", host: saved?.provider === "other" ? saved.host : "", port: saved?.provider === "other" ? String(saved.port) : "587" });
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [testing, startTest] = useTransition();
  const preset = v.provider === "other" ? null : PRESETS[v.provider];
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => (setV({ ...v, [key]: e.target.value }), setNote(null));
  const dirty = !saved || v.provider !== saved.provider || v.address !== saved.address || v.name !== saved.name || v.password !== "" || (v.provider === "other" && (v.host !== saved.host || v.port !== String(saved.port)));
  const items = SENDER_PROVIDERS.map((p) => ({ value: p, label: LABELS[p] }));

  return (
    <div className="grid gap-4">
      {saved && (
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone="green">
            <ShieldCheck aria-hidden="true" />
            Sends as {saved.name} &lt;{saved.address}&gt;
          </ToneBadge>
          <ToneBadge>
            {saved.host}:{saved.port}
          </ToneBadge>
          {saved.tested ? <ToneBadge tone="blue">Test email went out {saved.tested}</ToneBadge> : <ToneBadge tone="orange">Not tested yet</ToneBadge>}
        </div>
      )}

      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="sender-provider" className="text-xs text-muted-foreground">
            Provider
          </Label>
          <Select items={items} value={v.provider} onValueChange={(x) => x && (setV({ ...v, provider: x as SenderProvider }), setNote(null))}>
            <SelectTrigger id="sender-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sender-name" className="text-xs text-muted-foreground">
            Your name, as people see it
          </Label>
          <Input id="sender-name" value={v.name} onChange={set("name")} autoComplete="name" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sender-address" className="text-xs text-muted-foreground">
            Your email address
          </Label>
          <Input id="sender-address" type="email" value={v.address} onChange={set("address")} autoComplete="email" spellCheck={false} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sender-password" className="text-xs text-muted-foreground">
            App password
          </Label>
          <Input id="sender-password" type="password" value={v.password} onChange={set("password")} autoComplete="new-password" spellCheck={false} placeholder={saved ? "Saved: leave empty to keep it" : "abcd efgh ijkl mnop"} aria-describedby="sender-password-hint" />
        </div>
        {v.provider === "other" && (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="sender-host" className="text-xs text-muted-foreground">
                SMTP server
              </Label>
              <Input id="sender-host" value={v.host} onChange={set("host")} placeholder="smtp.example.com" spellCheck={false} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sender-port" className="text-xs text-muted-foreground">
                Port
              </Label>
              <Input id="sender-port" inputMode="numeric" value={v.port} onChange={set("port")} placeholder="587" />
            </div>
          </>
        )}
      </div>

      <p id="sender-password-hint" className="flex max-w-2xl items-start gap-2 text-xs text-muted-foreground">
        <KeyRound className="mt-px size-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>
          {preset ? preset.help : "Your provider's SMTP server and port (465, or 587 with STARTTLS), and an app password if it has them."} Not your normal password: an app password works only for this app, and you can revoke it on its own.{" "}
          {preset?.passwordUrl && <ExternalLink href={preset.passwordUrl}>Make one</ExternalLink>}
          {v.provider === "other" && " Outlook.com and Hotmail no longer accept app passwords, so they can't be used here."}
        </span>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {dirty && (
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const problem = await saveMailSender({ ...v, port: v.provider === "other" ? v.port : undefined, host: v.provider === "other" ? v.host : undefined });
                setNote(problem ? { text: problem, ok: false } : { text: "Saved: the server took your address and app password. Send yourself a test to be sure.", ok: true });
                if (!problem) setV((x) => ({ ...x, password: "" }));
              })
            }
            className="bg-brand font-semibold text-primary-foreground shadow-[0_0_18px_-4px] shadow-primary/50 hover:bg-brand hover:brightness-110"
          >
            {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
            {pending ? "Checking with the server…" : "Check and save"}
          </Button>
        )}
        {saved && !dirty && (
          <Button
            size="sm"
            variant="outline"
            disabled={testing}
            onClick={() =>
              startTest(async () => {
                const problem = await sendTestEmail();
                setNote(problem ? { text: problem, ok: false } : { text: `Sent: look in ${saved.address}'s inbox.`, ok: true });
              })
            }
          >
            {testing ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Send aria-hidden="true" />}
            Send a test to myself
          </Button>
        )}
        {saved && (
          <Button size="sm" variant="ghost" disabled={pending || testing} onClick={() => start(async () => (await removeMailSender(), setNote({ text: "Removed. Revoke the app password at your provider too.", ok: true })))} className="text-muted-foreground hover:text-(--tone-red-fg)">
            <Trash2 aria-hidden="true" />
            Remove
          </Button>
        )}
        <p role="status" className="text-sm empty:hidden">
          {note && <span className={note.ok ? "text-(--tone-green-fg)" : "text-(--tone-red-fg)"}>{note.text}</span>}
        </p>
      </div>
    </div>
  );
}
