import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Gated, LockedButton } from "./gates";

describe("a closed feature's button", () => {
  it("is a link to the step that opens it, saying what it needs and why", () => {
    const html = renderToStaticMarkup(<LockedButton label="Draft this" closed={{ step: "pdf", needs: "PDF maker", why: "Tectonic isn't here." }} />);
    expect(html).toContain('href="/setup?step=pdf"');
    expect(html).toContain('title="Tectonic isn&#x27;t here."');
    expect(html.replace(/<[^>]+>/g, "")).toBe("Draft thisneeds PDF maker");
  });

  it("is the button itself while the feature is open", () => {
    expect(renderToStaticMarkup(<Gated feature="draft" label="Draft this"><button>Draft</button></Gated>)).toBe("<button>Draft</button>");
  });
});
