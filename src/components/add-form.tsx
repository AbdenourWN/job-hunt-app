"use client";

import { ClipboardPaste, FileText, Link2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { addJob, draftJobs } from "@/app/actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { runsChanged } from "./live-runs";

const isLink = (text: string) => {
  try {
    return /^https?:$/.test(new URL(text).protocol);
  } catch {
    return false;
  }
};

/**
 * The link box, and the posting's text when a link can't be read. Pressing Read queues the work and
 * opens it on this page; the worker does the rest.
 */
export function AddForm({ initialUrl = "", needText = false }: { initialUrl?: string; needText?: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [withText, setWithText] = useState(needText);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    if (!isLink(url.trim())) return setError("Paste the job's full link, starting with https://");
    if (withText && (!title.trim() || !company.trim())) return setError("With the text, give the job title and the company too.");
    if (withText && text.trim().length < 80) return setError("Paste the whole posting: what the job is and what it asks for.");
    setError(null);
    start(async () => {
      try {
        const id = await addJob(withText ? { url: url.trim(), title, company, location, text } : { url: url.trim() });
        runsChanged();
        router.push(`/add?run=${id}`, { scroll: false });
      } catch {
        setError("The app couldn't take that. Check the link and the fields.");
      }
    });
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap gap-2.5">
        <div className="relative min-w-[260px] flex-1">
          <Link2 className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="add-url" className="sr-only">
            The job&apos;s link
          </label>
          <Input
            id="add-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.linkedin.com/jobs/view/… or any company job page"
            className="h-12 bg-background/60 pl-10 text-base"
            autoComplete="off"
          />
        </div>
        <Gated feature="fit" label="Read it" size="lg" className="h-12 px-5">
          <Button
            type="submit"
            size="lg"
            disabled={pending}
            className="h-12 bg-brand px-5 font-semibold text-primary-foreground shadow-[0_0_28px_-8px_var(--brand-2)] hover:bg-brand hover:brightness-110"
          >
            <Sparkles className={pending ? "animate-pulse" : ""} aria-hidden="true" />
            {withText ? "Add it" : "Read it"}
          </Button>
        </Gated>
      </div>

      {withText ? (
        <div className="grid animate-in gap-3 duration-300 fade-in slide-in-from-top-1">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="add-title">Job title</Label>
              <Input id="add-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Junior Backend Engineer" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="add-company">Company</Label>
              <Input id="add-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="add-place">Place (optional)</Label>
              <Input id="add-place" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Berlin, Germany, or Remote" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="add-text">The posting</Label>
            <Textarea id="add-text" value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste the whole posting: the role, what it asks for, the company." />
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setWithText(true)} className="flex w-fit items-center gap-1.5 text-sm text-primary hover:underline">
          <ClipboardPaste className="size-4" aria-hidden="true" />
          Paste the posting text instead
        </button>
      )}
      {error && <p className="text-sm text-(--tone-red-fg)">{error}</p>}
    </form>
  );
}

/** Draft it anyway, after the checks or the fit check stopped before the draft. */
export function DraftAnyway({ id, draftCost }: { id: number; draftCost: string }) {
  const [pending, start] = useTransition();
  return (
    <Gated feature="draft" label="Draft it anyway" size="lg">
      <Button
        variant="outline"
        size="lg"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await draftJobs([id]);
            runsChanged();
          })
        }
      >
        <FileText aria-hidden="true" />
        Draft it anyway
        <span className="text-xs font-normal text-muted-foreground">{draftCost}</span>
      </Button>
    </Gated>
  );
}

/** Reloads the page's data every 2 seconds while its job is being read, checked, scored or drafted. */
export function RefreshWhile({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), 2_000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}
