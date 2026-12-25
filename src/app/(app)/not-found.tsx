import { Construction } from "lucide-react";
import { EmptyNote, PageHeader } from "@/components/bits";
import { ListLink } from "@/components/list-memory";

/** Any address with no page yet: the pages still being built, or a job that doesn't exist. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Not here yet" />
      <EmptyNote title="This page doesn't exist yet, or the job isn't in the database" icon={Construction}>
        <ListLink href="/" className="text-primary underline-offset-4 hover:underline">
          Back to the Inbox
        </ListLink>
      </EmptyNote>
    </>
  );
}
