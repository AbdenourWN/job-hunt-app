"use client";

import { Check, ExternalLink, MailSearch, Unplug, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { checkGmail, connectGmail, decideSuggestion, disconnectGmail } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { runsChanged } from "./live-runs";

/**
 * Connect Gmail: the app gets Google's sign-in page ready, then you open it and approve read-only access there.
 * While you do, this page looks every few seconds, so it shows the connection as soon as it is made.
 */
export function ConnectGmailButton({ again }: { again: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!url) return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [url, router]);

  if (url) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button render={<a href={url} target="_blank" rel="noopener noreferrer" />} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
          <ExternalLink aria-hidden="true" />
          Continue on Google&apos;s page
        </Button>
        <span className="text-sm text-muted-foreground">Approve read-only access there; this page updates by itself.</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            try {
              setUrl(await connectGmail());
            } catch {
              setError("Couldn't get Google's page ready. Is private/google-oauth.json there?");
            }
          })
        }
        className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"
      >
        <MailSearch aria-hidden="true" />
        {again ? "Reconnect Gmail" : "Connect Gmail"}
      </Button>
      {error && <span className="text-sm text-(--tone-red-fg)">{error}</span>}
    </div>
  );
}

/** Forgets the connection and tells Google to drop it. The first press asks. */
export function DisconnectGmailButton() {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(t);
  }, [asking]);
  return (
    <Button variant="outline" disabled={pending} onClick={() => (asking ? start(() => disconnectGmail()) : setAsking(true))} className={asking ? "text-(--tone-red-fg)" : ""}>
      <Unplug aria-hidden="true" />
      {asking ? "Press again to disconnect" : "Disconnect"}
    </Button>
  );
}

/** Check Gmail now. */
export function CheckGmailButton({ busy }: { busy: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="mailCheck" label="Check Gmail" size="lg">
      <Button
        variant="outline"
        size="lg"
        disabled={pending || busy}
        onClick={() =>
          start(async () => {
            await checkGmail();
            runsChanged();
          })
        }
      >
        <MailSearch className={busy ? "animate-pulse" : ""} aria-hidden="true" />
        {busy ? "Checking Gmail…" : "Check Gmail"}
      </Button>
    </Gated>
  );
}

/** Accept a Gmail suggestion (it becomes a step) or dismiss it. */
export function SuggestionButtons({ emailId }: { emailId: number }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={pending} onClick={() => start(() => decideSuggestion(emailId, true))} className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110">
        <Check aria-hidden="true" />
        Accept
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => start(() => decideSuggestion(emailId, false))}>
        <X aria-hidden="true" />
        Dismiss
      </Button>
    </div>
  );
}
