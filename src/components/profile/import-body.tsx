/** An imported resume's page body, for Settings and the setup wizard: reading it, what went wrong, or the review. */
import { Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { RefreshWhile } from "@/components/add-form";
import { Notice, Panel } from "@/components/bits";
import { ImportReview } from "@/components/profile/import-review";
import { RetryImportButton } from "@/components/profile/retry-import";
import { getDb } from "@/db/client";
import { getImport } from "@/db/imports";
import { getRun } from "@/db/runs";
import { getSetting } from "@/db/settings";
import { ago } from "@/lib/format";
import { editorData } from "@/profile/editor-data";
import { draftCv, draftProfile, ResumeAnswer, writtenSummaries } from "@/profile/import";

/** One imported resume: reading it, what went wrong, or its draft next to your profile and CV. */
export async function ImportBody({ id, backHref, header }: { id: string; backHref: string; header: (title: string, description: string) => React.ReactNode }) {
  await connection();
  const db = getDb();
  const imported = /^\d+$/.test(id) ? getImport(db, Number(id)) : undefined;
  if (!imported) notFound();
  const run = imported.runId ? getRun(db, imported.runId) : undefined;
  const parsed = imported.draft ? ResumeAnswer.safeParse(imported.draft) : null;
  const reading = !parsed && !!run && (run.status === "queued" || run.status === "running");
  const back = (
    <Link href={backHref} className="font-medium text-primary hover:underline">
      Back to your profile
    </Link>
  );

  return (
    <>
      {header("Import from a resume", `${imported.source} · ${ago(imported.createdAt)}. Nothing changes your profile or CV until you save it in the editors.`)}
      <RefreshWhile active={reading} />
      {parsed?.success ? (
        (() => {
          const mine = editorData();
          return (
            <ImportReview
              mine={{ profile: mine.profile, cv: mine.cv, detailed: mine.detailed }}
              mode={getSetting(db, "cvMode")}
              draft={{ profile: draftProfile(parsed.data), cv: draftCv(parsed.data) }}
              written={writtenSummaries(parsed.data)}
              questions={parsed.data.questions}
              source={imported.source}
              backHref={backHref}
            />
          );
        })()
      ) : reading ? (
        <Panel>
          <div role="status" className="flex items-center gap-3 py-2">
            <Loader2 className="size-5 animate-spin text-(--brand-1) motion-reduce:animate-none" aria-hidden="true" />
            <div>
              <p className="font-medium">{run?.status === "queued" ? (run.waitUntil ? "Waiting for your AI limit" : "Waiting for the worker") : (run?.progress?.label ?? "Reading your resume")}</p>
              <p className="text-sm text-muted-foreground">Usually under a minute. You can leave this page: a notification says when it&apos;s read.</p>
            </div>
          </div>
        </Panel>
      ) : (
        <div className="grid gap-3">
          <Notice tone="red">
            {parsed && !parsed.success ? "The AI's answer didn't have the expected shape." : run?.error ? `It couldn't be read: ${run.error}` : "It wasn't read: the run is gone."}
          </Notice>
          <div className="flex flex-wrap items-center gap-4">
            <RetryImportButton id={imported.id}>
              <RotateCcw aria-hidden="true" />
              Try again
            </RetryImportButton>
            {back}
          </div>
        </div>
      )}
    </>
  );
}
