/** A numbered guide for what happens outside the app: each step's words, a value to copy, and a link that opens a new tab. */
import type { GuideStep } from "@/setup/guide";

export function GuideSteps({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="grid gap-3">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3 text-[15px]">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold tabular-nums">
            {i + 1}
          </span>
          <span className="grid min-w-0 gap-1.5 pt-0.5">
            <span>{s.text}</span>
            {s.code && <code className="block overflow-x-auto rounded-lg border bg-background px-3 py-2 font-mono text-sm whitespace-pre">{s.code}</code>}
            {s.link && (
              <a href={s.link.href} target="_blank" rel="noopener noreferrer" className="w-fit text-sm font-medium text-primary hover:underline">
                {s.link.label} ↗
              </a>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
