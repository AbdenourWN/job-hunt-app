"use client";

import { ClipboardPaste, FileUp, Loader2, Sparkles, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type DragEvent } from "react";
import { startResumeImport } from "@/app/profile-actions";
import { Gated } from "@/components/gates";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.docx,.tex,.txt,.md";

const size = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Import from a resume: drop a file or paste the text. The file is read on this computer; the AI then writes a
 * draft you review part by part. Nothing changes your profile or CV until you save it in the editors.
 */
/** `reviewBase`: where an import's review opens, followed by its id (Settings, or the setup wizard). */
export function ResumeImport({ last, reviewBase = "/settings/import/" }: { last: { id: number; source: string; when: string; state: "reading" | "ready" | "failed" } | null; reviewBase?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = pasting ? text.trim().length > 0 : !!file;

  const pick = (f: File | undefined) => {
    setError(null);
    if (f) setFile(f);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files[0]);
  };
  const submit = () =>
    start(async () => {
      setError(null);
      const form = new FormData();
      if (pasting) form.set("text", text);
      else if (file) form.set("file", file);
      const r = await startResumeImport(form);
      if ("error" in r) return setError(r.error);
      router.push(`${reviewBase}${r.id}`);
    });

  return (
    <section aria-labelledby="import-title" className="relative overflow-hidden rounded-xl border border-(--brand-1)/20 bg-card p-4">
      <div aria-hidden="true" className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-(--glow-2) blur-2xl" />
      <div className="relative grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="import-title" className="flex items-center gap-2 font-semibold">
              <Sparkles className="size-4 text-(--brand-2)" aria-hidden="true" />
              Import from a resume
            </h2>
            <p className="text-sm text-muted-foreground">The AI fills a draft CV and profile from it, using only what the resume says. You check each part before anything changes.</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => (setPasting(!pasting), setError(null))}>
            {pasting ? <FileUp aria-hidden="true" /> : <ClipboardPaste aria-hidden="true" />}
            {pasting ? "Upload a file instead" : "Paste the text instead"}
          </Button>
        </div>

        {pasting ? (
          <div className="grid gap-1.5">
            <Label htmlFor="resume-text" className="text-xs text-muted-foreground">
              Your resume&apos;s text
            </Label>
            <Textarea id="resume-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="Paste all of it: the AI reads it as a whole." className="max-h-80" />
          </div>
        ) : (
          <div
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            className={cn("grid place-items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors duration-200", over ? "border-(--brand-1)/60 bg-(--glow)" : "border-border")}
          >
            {file ? (
              <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                <FileUp className="size-4 text-(--brand-1)" aria-hidden="true" />
                <span className="font-medium">{file.name}</span>
                <span className="text-muted-foreground">{size(file.size)}</span>
                <Button variant="ghost" size="icon-xs" aria-label="Remove this file" onClick={() => setFile(null)}>
                  <X aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <>
                <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm">
                  Drop your resume here, or{" "}
                  <button type="button" onClick={() => input.current?.click()} className="font-medium text-primary underline-offset-2 hover:underline">
                    choose a file
                  </button>
                </p>
                <p className="text-xs text-muted-foreground">PDF, Word (.docx), .tex or text, up to 5 MB. It&apos;s read on this computer and not kept.</p>
              </>
            )}
            <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pick(e.target.files?.[0] ?? undefined)} />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Gated feature="resume" label="Read it">
            <Button onClick={submit} disabled={!ready || pending} className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110">
              {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
              {pending ? "Reading the file…" : "Read it"}
            </Button>
          </Gated>
          <p role="status" className="text-sm">
            {error ? (
              <span className="text-red-600 dark:text-red-400">{error}</span>
            ) : last ? (
              <span className="text-muted-foreground">
                Last import: {last.source}, {last.when} ·{" "}
                <Link href={`${reviewBase}${last.id}`} className="font-medium text-primary hover:underline">
                  {last.state === "reading" ? "still reading" : last.state === "ready" ? "review it" : "see what went wrong"}
                </Link>
              </span>
            ) : (
              <span className="text-muted-foreground">One AI request, at the model set for Resume import in Settings, AI.</span>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
