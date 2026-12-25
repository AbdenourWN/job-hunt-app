/**
 * Every request passes here first. One made to any address but this computer's own is refused. Then, until you
 * finish setting up, every page of the app leads to the setup wizard (/setup). After that the pages are open; what
 * isn't set up closes only the features that need it.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { isLocalHost } from "@/lib/local-host";
import { setupFinished } from "@/setup/state";

// Open before setup is finished: the wizard itself, the app's API (draft PDFs and previews), Next's own files and images.
const OPEN = /^\/(setup|api|_next)(\/|$)|\.(png|jpe?g|svg|webp|ico)$/;

export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  if (!isLocalHost(host)) return new NextResponse("This app only answers on this computer: open it at http://127.0.0.1.", { status: 403 });
  if (OPEN.test(request.nextUrl.pathname) || setupFinished(getDb())) return NextResponse.next();
  return NextResponse.redirect(new URL("/setup", `http://${host}`));
}

// Everything but the built scripts and styles, which hold nothing of yours.
export const config = { matcher: ["/((?!_next/static/).*)"] };
