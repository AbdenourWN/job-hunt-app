import { Construction } from "lucide-react";
import Link from "next/link";
import { EmptyNote } from "@/components/bits";

/** An address with no page at all. A job or company that doesn't exist shows the app's own (app)/not-found.tsx. */
export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-screen max-w-xl place-items-center px-4">
      <EmptyNote title="There's no page at this address" icon={Construction}>
        <Link href="/" className="text-primary underline-offset-4 hover:underline">
          Back to the Inbox
        </Link>
      </EmptyNote>
    </main>
  );
}
