import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getSetting } from "@/db/settings";

/** What the desktop program itself needs to know from Settings (desktop/main.cjs). */
export async function GET() {
  await connection();
  return Response.json({ updateCheck: getSetting(getDb(), "updateCheck") });
}
