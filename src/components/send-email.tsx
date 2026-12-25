"use client";

import { CornerDownLeft, Loader2, MailCheck, Paperclip, Send, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { sendContactEmail } from "@/app/mail-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ToneBadge } from "./bits";

/** What the Send button knows, worked out on the server (times already as words). */
export interface SendView {
  from: string | null;
  /** "3 days ago" when you emailed them, and "yesterday" when they replied. */
  emailed: { when: string; replied: string | null } | null;
  attachment: string | null;
  left: number;
}

/**
 * Send this person the saved email, from your address, after a confirm dialog that shows exactly what goes out.
 * Unsaved edits must be saved first, so what you read is what's sent.
 */
export function SendEmail({ contactId, to, subject, text, view, changed, flagged }: { contactId: number; to: { name: string; address: string }; subject: string; text: string; view: SendView; changed: boolean; flagged: number }) {
  const [open, setOpen] = useState(false);
  const [attach, setAttach] = useState(!!view.attachment);
  const [error, setError] = useState<string | null>(null);
  const [sentNow, setSentNow] = useState(false);
  const [pending, start] = useTransition();
  const attachId = useId();

  if (!view.from)
    return (
      <p className="text-xs text-muted-foreground">
        To send it from here,{" "}
        <Link href="/settings?tab=gmail" className="font-medium text-primary hover:underline">
          set up sending in Settings → Email
        </Link>
        .
      </p>
    );

  const again = !!view.emailed;
  const blocked = changed ? "Save your changes first: the saved text is what's sent." : view.left === 0 ? "That's the most emails for today: send more tomorrow." : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {view.emailed && (
        <ToneBadge tone={view.emailed.replied ? "violet" : "green"}>
          {view.emailed.replied ? <CornerDownLeft aria-hidden="true" /> : <MailCheck aria-hidden="true" />}
          {view.emailed.replied ? `Replied ${view.emailed.replied}` : `Emailed ${view.emailed.when}`}
        </ToneBadge>
      )}
      <Button
        size="sm"
        variant={again ? "outline" : "default"}
        disabled={!!blocked}
        title={blocked ?? undefined}
        onClick={() => (setError(null), setSentNow(false), setOpen(true))}
        className={again ? undefined : "bg-brand font-semibold text-primary-foreground shadow-[0_0_18px_-4px] shadow-primary/50 transition-[filter,box-shadow] hover:bg-brand hover:brightness-110 hover:shadow-primary/70"}
      >
        <Send aria-hidden="true" />
        {again ? "Send again…" : "Send…"}
      </Button>
      {blocked && <span className="text-xs text-muted-foreground">{blocked}</span>}
      {sentNow && (
        <span role="status" className="text-xs text-(--tone-green-fg)">
          Sent.
        </span>
      )}

      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Send this email to {to.name}?</DialogTitle>
            <DialogDescription>It goes out now from your address, exactly as below. You can&apos;t take it back.</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[72px_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">From</dt>
            <dd className="break-all">{view.from}</dd>
            <dt className="text-muted-foreground">To</dt>
            <dd className="break-all">
              {to.name} &lt;{to.address}&gt;
            </dd>
            <dt className="text-muted-foreground">Subject</dt>
            <dd className="font-medium">{subject}</dd>
          </dl>
          <div className="max-h-64 overflow-y-auto rounded-lg bg-muted/40 p-3 text-sm leading-relaxed whitespace-pre-wrap ring-1 ring-foreground/5">{text}</div>
          {view.attachment && (
            <div className="flex items-center gap-2">
              <Checkbox id={attachId} checked={attach} onCheckedChange={(on) => setAttach(on === true)} />
              <Label htmlFor={attachId} className="gap-1.5 font-normal">
                <Paperclip className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Attach {view.attachment}
              </Label>
            </div>
          )}
          {(again || flagged > 0) && (
            <ul className="grid gap-1 text-xs text-(--tone-orange-fg)">
              {again && (
                <li className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                  You already emailed them {view.emailed!.when}.
                </li>
              )}
              {flagged > 0 && (
                <li className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                  The checks flagged {flagged === 1 ? "something" : `${flagged} things`} in these messages: see the card.
                </li>
              )}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-(--tone-red-fg)">
              {error}
            </p>
          )}
          <DialogFooter className="items-center sm:justify-between">
            <span className="text-xs text-muted-foreground">{view.left} left today</span>
            <div className="flex gap-2">
              <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
              <Button
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const problem = await sendContactEmail(contactId, { attachCv: attach && !!view.attachment, again });
                    setError(problem);
                    if (!problem) {
                      setOpen(false);
                      setSentNow(true);
                    }
                  })
                }
                className="bg-brand font-semibold text-primary-foreground hover:bg-brand hover:brightness-110"
              >
                {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Send aria-hidden="true" />}
                {pending ? "Sending…" : "Send now"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
