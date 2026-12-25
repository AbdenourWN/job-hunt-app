import { describe, expect, it } from "vitest";
import { loadHtml, MOST_DEPTH, readText, shallow } from "./html";
import { htmlToText } from "./text";

describe("reading a page", () => {
  it("gives a normal page whole, accents cut across two chunks included", async () => {
    const bytes = new TextEncoder().encode("<p>Société Générale</p>");
    const cut = 7; // inside the first "é"
    const body = new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, cut));
        c.enqueue(bytes.slice(cut));
        c.close();
      },
    });
    expect(await readText(new Response(body))).toBe("<p>Société Générale</p>");
  });

  it("stops downloading at the limit", async () => {
    let sent = 0;
    let cancelled = false;
    const endless = new ReadableStream({
      pull(c) {
        sent++;
        c.enqueue(new TextEncoder().encode("x".repeat(1000)));
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(await readText(new Response(endless), 5_500)).toHaveLength(5_500);
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThan(10);
  });

  it("is empty when there's no body", async () => {
    expect(await readText(new Response(null))).toBe("");
  });
});

describe("a page's depth", () => {
  it("leaves a real page alone, however long: closed tags, void tags, comments and scripts don't nest", () => {
    const page = `<!doctype html><!-- <div><div> --><script>if (a < b) document.write("<div><div>")</script>${"<p>One<br>two <b>three</b> <img src=x> 3 < 4".repeat(5000)}`;
    expect(shallow(page)).toBe(page);
    expect(loadHtml(page)("p")).toHaveLength(5000);
  });

  it("cuts a page made to hang the parser, and still reads what came before", () => {
    const deep = `<h1>Analyst</h1>${"<div>".repeat(50_000)}x`;
    expect(shallow(deep).match(/<div>/g)).toHaveLength(MOST_DEPTH + 1);
    const started = performance.now();
    expect(htmlToText(deep)).toBe("Analyst");
    expect(performance.now() - started).toBeLessThan(3_000);
  });

  it("reads past half a character, which would make the parser throw", () => {
    expect(htmlToText("<p>Hi \udc00 there</p>")).toBe("Hi \ufffd there");
  });

  it("goes through millions of characters in one pass", () => {
    const started = performance.now();
    for (const piece of ["<", "<!--", "<script>", "</", "<a "]) loadHtml(piece.repeat(200_000));
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});
