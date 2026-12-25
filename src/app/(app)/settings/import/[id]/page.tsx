import { Suspense } from "react";
import { PageHeader, PageLoading } from "@/components/bits";
import { ImportBody } from "@/components/profile/import-body";

export default function ImportPage({ params }: PageProps<"/settings/import/[id]">) {
  return (
    <Suspense fallback={<PageLoading title="Import from a resume" />}>
      <ImportView params={params} />
    </Suspense>
  );
}

async function ImportView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImportBody id={id} backHref="/settings?tab=profile" header={(title, description) => <PageHeader title={title} description={description} />} />;
}
