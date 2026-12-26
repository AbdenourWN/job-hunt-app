"use client";

import { FileUp, FolderOpen, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { startResumeImport } from "@/app/profile-actions";
import { BIG_OUTLINE } from "@/components/setup/step";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.docx,.tex,.txt,.md";

/**
 * Drop your resume or choose the file, and it is read at once: no second button. The file is read on this computer;
 * its text goes to your AI in one request. `reviewBase` is where the result opens, followed by its id.
 */
export function ResumeDrop({ reviewBase, error: shown, onStart }: { reviewBase: string; error?: string; onStart?: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (field: "file" | "text", value: File | string) => {
    if (pending) return;
    onStart?.();
    setError(null);
    setName(typeof value === "string" ? "your text" : value.name);
    start(async () => {
      const form = new FormData();
      form.set(field, value);
      try {
        const r = await startResumeImport(form);
        if ("error" in r) setError(r.error);
        else router.push(`${reviewBase}${r.id}`);
      } catch {
        setError("That file couldn't be opened. Try another one, or paste the text.");
      }
    });
  };
  const wrong = error ?? shown;

  return (
    <div className="grid gap-3">
      {pasting ? (
        <div className="grid gap-3 rounded-2xl border bg-card p-5">
          <label htmlFor="resume-text" className="text-[15px] font-semibold">
            Your resume&apos;s text
          </label>
          <Textarea id="resume-text" value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste all of it." className="max-h-96 rounded-[10px] text-base" />
          <button type="button" onClick={() => send("text", text)} disabled={pending || !text.trim()} className={cn(BIG_OUTLINE, "w-fit")}>
            {pending && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {pending ? "Starting…" : "Read this text"}
          </button>
        </div>
      ) : (
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files[0]) send("file", e.dataTransfer.files[0]);
          }}
          className={cn("grid min-h-64 content-center justify-items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-8 text-center transition-colors", over ? "border-primary bg-primary/10" : wrong ? "border-(--tone-red-fg)/60" : "border-input bg-card/50")}
        >
          <span className="grid size-15 place-items-center rounded-2xl bg-primary/15 text-primary">{pending ? <Loader2 className="size-7 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileUp className="size-7" aria-hidden="true" />}</span>
          <h2 className="text-[21px] font-semibold">{pending ? `Opening ${name}` : over ? "Let go to add it" : "Drop your resume here"}</h2>
          <p className="text-muted-foreground">PDF, Word or text</p>
          <button id="resume-file" type="button" onClick={() => input.current?.click()} disabled={pending} className={BIG_OUTLINE}>
            <FolderOpen className="size-4.5" aria-hidden="true" />
            Choose a file
          </button>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) send("file", file);
            }}
          />
        </div>
      )}
      <p role="alert" className="text-[15px] text-(--tone-red-fg) empty:hidden">
        {error}
      </p>
      <button type="button" onClick={() => (setPasting(!pasting), setError(null))} disabled={pending} className="flex min-h-11 w-fit items-center rounded-lg text-[15px] font-medium text-primary hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        {pasting ? "Choose a file instead" : "Paste the text instead"}
      </button>
    </div>
  );
}
