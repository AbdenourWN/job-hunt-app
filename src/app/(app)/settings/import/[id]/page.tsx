import { Suspense } from "react";
import { PageLoading } from "@/components/bits";
import { ImportBody } from "@/components/profile/import-body";

export default function ImportPage({ params }: PageProps<"/settings/import/[id]">) {
  return (
    <Suspense fallback={<PageLoading title="Is this right?" />}>
      <ImportView params={params} />
    </Suspense>
  );
}

async function ImportView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImportBody id={id} backHref="/settings?tab=profile" />;
}
