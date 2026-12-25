import { readFileSync } from "node:fs";
import path from "node:path";
import { connection, type NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { getDraft } from "@/db/drafts";
import { draftPdf, pdfPreview } from "@/draft/folder";

/**
 * A draft's CV (/drafts/11/cv) or letter (/drafts/11/letter) as a PDF; ?download saves it, ?preview
 * sends its page as an image. It serves only those two files of that draft's folder, nothing else on the disk.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/drafts/[id]/[file]">) {
  const { id, file } = await ctx.params;
  await connection();
  if (!/^\d+$/.test(id) || (file !== "cv" && file !== "letter")) return new Response("Not found", { status: 404 });
  const folder = getDraft(getDb(), Number(id))?.folder;
  const pdf = folder ? draftPdf(folder, file) : null;
  if (!pdf) return new Response("This draft has no PDF", { status: 404 });
  if (req.nextUrl.searchParams.has("preview")) {
    return new Response(new Uint8Array(await pdfPreview(pdf)), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
  }
  const name = path.basename(pdf);
  return new Response(new Uint8Array(readFileSync(pdf)), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${req.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
