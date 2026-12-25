import { describe, expect, it } from "vitest";
import type { Cv } from "@/profile/cv";
import { compilePdf } from "./latex";
import { cvTex, defaultChoice, shorter } from "./cv";
import { testCv } from "./fakes";
import { beyondSource, droppable, tailorCv, type TailoredCvAnswer } from "./tailor";
import { spawnSync } from "node:child_process";

const hasLatex = !spawnSync("pdflatex", ["--version"]).error && !spawnSync("pdftotext", ["-v"]).error;

const full = (): Cv => {
  const cv = testCv();
  cv.experience.push({ id: "globex", role: "Support Intern", company: "Globex", place: null, dates: "Jun 2025 – Aug 2025", show: 2, lines: ["Answered 30 tickets a week.", "Wrote help pages in Markdown."] });
  cv.projects.push({ id: "bot", name: "Chat Bot", links: [], show: 1, lines: ["Built a chat bot with LangChain."] });
  return cv;
};
const answer = (over: Partial<TailoredCvAnswer> = {}): TailoredCvAnswer => ({
  title: "Backend Engineer",
  summary: "Backend engineer who built a FastAPI service at Acme and data pipelines in Python.",
  entries: [
    { id: "acme", lines: [{ text: "Built a **FastAPI** service that handles 40 requests per second.", from: [1] }, { text: "Wrote 12 Python data pipelines, making reports 50% faster.", from: [2] }] },
    { id: "globex", lines: [{ text: "Wrote help pages and answered 30 tickets a week.", from: [1, 2] }] },
    { id: "bot", lines: [{ text: "Built a chat bot with LangChain in Python.", from: [1] }] },
  ],
  skills: [{ group: "Languages", items: ["Python", "Go"] }, { group: "Back-End", items: ["FastAPI", "REST API"] }],
  ...over,
});
const acme = (...lines: { text: string; from: number[] }[]) => tailorCv(full(), "", answer({ entries: [{ id: "acme", lines }] }), ["Kubernetes"]);

describe("a line held to its source", () => {
  const source = "Built a FastAPI service handling 40 requests per second at Acme.";
  const terms = ["Python", "Go", "Kubernetes", "FastAPI"];
  it.each([
    ["Built a service in Python with FastAPI for 40 requests per second.", null],
    ["Built a service for forty requests per second.", null],
    ["Built a FastAPI service handling 400 requests per second.", "it adds the number 400"],
    ["Built three FastAPI services.", "it adds the number 3"],
    ["Built a FastAPI service on Kubernetes.", "it adds Kubernetes"],
    ["Built a FastAPI service for Initech.", "it adds Initech"],
    ["Built a FastAPI service with gRPC.", "it adds gRPC"],
    ["Led work on a FastAPI service.", "it claims leading others"],
    ["Built a FastAPI service that improved response times.", "it claims a result"],
    ["Built a FastAPI service in production.", "it claims production use"],
  ])("%s", (text, why) => expect(beyondSource(text, source, terms)).toBe(why));

  it("knows that German nouns have capitals, and still sees a new tool", () => {
    const own = "Dienst mit FastAPI gebaut.";
    expect(beyondSource("Einen Dienst für Anfragen mit FastAPI gebaut.", own, [], true)).toBeNull();
    expect(beyondSource("Einen Dienst mit NestJS gebaut.", own, [], true)).toBe("it adds NestJS");
  });
});

describe("a CV written for one job", () => {
  it("keeps what holds, with the words each line came from", () => {
    const { tailored, flags } = tailorCv(full(), "", answer(), ["Python"]);
    expect(flags).toEqual([]);
    expect(tailored.cv.experience.map((e) => [e.id, e.role, e.dates, e.lines])).toEqual([
      ["acme", "Software Engineering Intern", "Mar 2025 – Sep 2025", ["Built a **FastAPI** service that handles 40 requests per second.", "Wrote 12 Python data pipelines, making reports 50% faster."]],
      ["globex", "Support Intern", "Jun 2025 – Aug 2025", ["Wrote help pages and answered 30 tickets a week."]],
    ]);
    // Projects that weren't picked stay out, and skills keep your spelling.
    expect(tailored.cv.projects.map((p) => p.id)).toEqual(["bot"]);
    expect(tailored.cv.skills).toEqual([{ label: "Languages", items: ["Python", "Go"] }, { label: "Back-End", items: ["FastAPI", "REST APIs"] }]);
    expect(tailored.sources.globex).toEqual([{ from: ["Answered 30 tickets a week.", "Wrote help pages in Markdown."] }]);
    expect(tailored.cv.education).toEqual(full().education);
  });

  it("uses your own line where a rewrite says more, and says why", () => {
    const { tailored, flags } = acme({ text: "Led a team that built a React dashboard.", from: [3] });
    expect(tailored.cv.experience[0].lines).toEqual(["Built a React dashboard for the support team."]);
    expect(tailored.sources.acme[0].why).toBe("it claims leading others");
    expect(flags[0]).toMatchObject({ check: "choice", label: "Your own words are used in 1 place where a rewrite said more than your resume" });
  });

  it("never repeats a line or a figure, and drops a line with no source", () => {
    const { tailored } = acme(
      { text: "Built a FastAPI service for 40 requests per second.", from: [1] },
      { text: "Served 40 requests per second.", from: [4] },
      { text: "Built a FastAPI service.", from: [1] },
      { text: "Built things.", from: [9] },
    );
    expect(tailored.cv.experience[0].lines).toHaveLength(1);
  });

  it("keeps a job the answer left out, with its first line", () => {
    const { tailored } = acme({ text: "Built a React dashboard.", from: [3] });
    expect(tailored.cv.experience[1]).toMatchObject({ id: "globex", lines: ["Answered 30 tickets a week."], show: 1 });
  });

  it("falls back on your summary and skills when the answer's don't hold", () => {
    const { tailored, flags } = tailorCv(full(), "", answer({ summary: "Senior engineer with 9 years at Initech.", skills: [{ group: "Languages", items: ["Python", "Rust"] }] }), []);
    expect(tailored.cv.summaries.tailored).toBe(full().summaries.backend);
    expect(tailored.ownSummary).toBe(true);
    expect(tailored.cv.skills).toEqual(full().skills);
    expect(flags.map((f) => f.label)).toEqual(["Your own summary is used: it adds the number 9", "Skills your resume doesn't list were left out", "All your skills are shown: too few were picked"]);
  });
});

describe("fitting a tailored CV on a page", () => {
  it("drops the least relevant project once every entry is down to one line, and never a job", () => {
    const { tailored } = tailorCv(full(), "", answer({ entries: [{ id: "bot", lines: [{ text: "Built a chat bot.", from: [1] }] }, { id: "site", lines: [{ text: "A site in Next.js.", from: [1] }] }] }), []);
    let choice = defaultChoice(tailored.cv);
    const cuts: string[] = [];
    for (let next = shorter(choice, droppable(tailored)); next; next = shorter(choice, droppable(tailored))) {
      choice = next.choice;
      cuts.push(next.cut);
    }
    expect(cuts).toEqual(["site", "bot"]);
    const tex = cvTex(tailored.cv, choice);
    expect(tex).toContain("Globex");
    expect(tex).not.toContain("Chat Bot");
    expect(shorter(defaultChoice({ ...testCv(), experience: [], projects: [] }))).toBeNull();
  });

  it.skipIf(!hasLatex)("builds the PDF, with and without projects", async () => {
    const { tailored } = tailorCv(full(), "", answer(), []);
    const choice = defaultChoice(tailored.cv);
    const [all, none] = await Promise.all([compilePdf(cvTex(tailored.cv, choice)), compilePdf(cvTex(tailored.cv, { ...choice, lines: { ...choice.lines, bot: [] } }))]);
    expect([all.pages, none.pages]).toEqual([1, 1]);
    expect(all.text.replace(/\s+/g, " ")).toContain("Built a chat bot with LangChain in Python.");
    expect(none.text).not.toContain("Chat Bot");
    expect(none.text).not.toMatch(/projects/i);
  }, 60_000);
});
