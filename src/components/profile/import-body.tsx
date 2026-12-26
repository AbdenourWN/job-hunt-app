/** An imported resume's page in Settings: reading it, what went wrong, or checking and saving it. */
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader } from "@/components/bits";
import { getDb } from "@/db/client";
import { getImport } from "@/db/imports";
import { ago } from "@/lib/format";
import { importState } from "@/profile/review-data";
import { ImportFailed, ImportReading } from "./import-reading";
import { ImportReview } from "./import-review";

export async function ImportBody({ id, backHref }: { id: string; backHref: string }) {
  await connection();
  const db = getDb();
  const imported = /^\d+$/.test(id) ? getImport(db, Number(id)) : undefined;
  if (!imported) notFound();
  const state = importState(db, imported);
  return (
    <>
      {state.kind === "ready" ? (
        <PageHeader title="Is this right?" description={`${imported.source}, read ${ago(imported.createdAt)}. Edit anything that's wrong, then save it all at once. Nothing changes before that.`} />
      ) : (
        <PageHeader title={state.kind === "reading" ? "Reading your resume" : "Your resume"} description={state.kind === "reading" ? "You can leave this page: a notification says when it's read." : undefined} />
      )}
      {state.kind === "ready" ? (
        <ImportReview key={imported.id} data={state.data} backHref={backHref} />
      ) : (
        <div className="grid gap-4">
          {state.kind === "reading" ? <ImportReading source={imported.source} label={state.label} /> : <ImportFailed id={imported.id} error={state.error} />}
          <Link href={backHref} className="w-fit text-sm font-medium text-primary hover:underline">
            Back to your profile
          </Link>
        </div>
      )}
    </>
  );
}
