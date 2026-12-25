import { testCandidate } from "@/candidate/fakes";
import { describe, expect, it } from "vitest";
import type { Job } from "@/db/jobs";
import { jobCard, trimPosting } from "./card";
import { fitPrompt, fitSystem, toFit } from "./prompt";

const job = (over: Partial<Job> = {}): Job => ({
  id: 1,
  key: "acme|backend|pt",
  source: "freehire",
  sourceId: "x",
  url: "https://example.com/1",
  title: "Junior Backend Engineer",
  company: "Acme",
  location: "Lisbon, Portugal",
  countries: ["pt"],
  cities: [],
  workMode: "hybrid",
  seniority: "junior",
  postedAt: null,
  description: null,
  details: {},
  stage: "checked",
  checks: [],
  dropReason: null,
  droppedBy: null,
  fit: null,
  freshness: null,
  keptByYou: false,
  sentAt: null,
  alsoAt: [],
  foundByRun: null,
  firstSeenAt: "2026-11-01T00:00:00.000Z",
  lastSeenAt: "2026-11-01T00:00:00.000Z",
  checkedAt: null,
  ...over,
});

describe("trimming a posting", () => {
  it("keeps what the job needs and cuts benefits, the company blurb and equal-opportunity text", () => {
    const posting = [
      "About us",
      "We are a fast-growing fintech loved by millions.",
      "Your responsibilities",
      "- Build REST APIs in Python.",
      "Requirements",
      "- 0-2 years of experience with FastAPI.",
      "What we offer",
      "- Free lunch and a gym.",
      "Your profile",
      "- You know SQL.",
      "We are an equal opportunity employer and welcome everyone.",
    ].join("\n");
    expect(trimPosting(posting)).toBe(
      "Your responsibilities\nBuild REST APIs in Python.\nRequirements\n0-2 years of experience with FastAPI.\nYour profile\nYou know SQL.",
    );
  });

  it("stops at the length limit, at a line's end", () => {
    const long = Array.from({ length: 50 }, (_, i) => `Line number ${i} about the job.`).join("\n");
    const trimmed = trimPosting(long, 100);
    expect(trimmed.length).toBeLessThanOrEqual(100);
    expect(trimmed.endsWith(".")).toBe(true);
  });
});

describe("the job card", () => {
  it("uses freehire's summary and requirements when there are enough, with the flags", () => {
    const card = jobCard(
      job({
        details: {
          summary: "Junior role building APIs.",
          salary: "30,000–40,000 EUR a year",
          requirements: [
            { text: "Python", priority: "required" },
            { text: "FastAPI", priority: "required" },
            { text: "Docker", priority: "preferred" },
          ],
        },
        checks: [
          { rule: "french", effect: "flag", label: "French at a professional level", evidence: "Fluent French" },
          { rule: "sponsorship", effect: "flag", label: "Mentions visa sponsorship or relocation", evidence: "We sponsor visas." },
        ],
        description: "The long posting text that is not needed here.",
      }),
      3,
    );
    expect(card).toBe(
      [
        "[3] Junior Backend Engineer at Acme",
        "Place: Lisbon, Portugal, hybrid · Salary: 30,000–40,000 EUR a year",
        'Flags: French at a professional level ("Fluent French"); Mentions visa sponsorship or relocation',
        "Summary: Junior role building APIs.",
        "Required: Python; FastAPI",
        "Preferred: Docker",
      ].join("\n"),
    );
  });

  it("falls back to the trimmed posting text", () => {
    expect(jobCard(job({ description: "Requirements\n- Python and SQL.", workMode: null, location: null }), 1)).toBe(
      "[1] Junior Backend Engineer at Acme\nPlace: place not given\nPosting:\nRequirements\nPython and SQL.",
    );
  });
});

describe("the question and the answer", () => {
  it("puts the profile in the fixed instructions and numbers the jobs", () => {
    expect(fitSystem("PROFILE TEXT", testCandidate)).toMatch(/Candidate profile:\nPROFILE TEXT$/);
    expect(fitPrompt([job(), job({ title: "Backend Developer" })])).toMatch(/^Score these 2 jobs\.\n\n\[1\] Junior Backend Engineer at Acme\n[\s\S]*\n\n\[2\] Backend Developer at Acme/);
  });

  it("computes the overall score from the sub-scores and keeps 2 reasons and gaps at most", () => {
    const fit = toFit({ n: 1, skills: 80, level: 90, direction: 60, dealBreaker: " ", reasons: ["a", "b", "c"], gaps: [] }, "sonnet", new Date("2026-11-01T10:00:00Z"));
    expect(fit).toEqual({ score: 76, skills: 80, level: 90, direction: 60, reasons: ["a", "b"], gaps: [], dealBreaker: null, model: "sonnet", at: "2026-11-01T10:00:00.000Z" });
  });
});
