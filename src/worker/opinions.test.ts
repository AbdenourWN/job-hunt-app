import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import { claudeArgs, jsonSchemaOf } from "@/claude/ask";
import { checkOpinions, OpinionsAnswer } from "@/companies/opinions";
import { getCompany } from "@/db/companies";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { companies, notifications, runs } from "@/db/schema";
import { tick } from "./loop";
import { opinionsHandler } from "./opinions";

let db: AppDb;

const ANSWER = {
  ratings: [
    { site: "Glassdoor", rating: 3.9, reviews: "120 reviews", url: "https://www.glassdoor.com/Reviews/Acme-Reviews-E1.htm" },
    { site: "Made up", rating: 9, reviews: null, url: "https://example.org/acme" },
  ],
  points: [
    { text: "Juniors get a mentor and real projects early.", tone: "good", topic: "juniors and learning", source: "Glassdoor", url: "https://www.glassdoor.com/Reviews/Acme-Reviews-E1.htm" },
    { text: "Several reorganisations in two years.", tone: "bad", topic: "stability", source: "Reddit", url: "https://www.reddit.com/r/cscareerquestionsEU/comments/abc/acme/" },
    { text: "Great place to work!", tone: "good", topic: "culture", source: "Acme", url: "https://careers.acme.example/life" },
    { text: "Friendly team.", tone: "good", topic: "culture", source: "LinkedIn", url: "https://www.linkedin.com/posts/someone_acme" },
    { text: "No link.", tone: "mixed", topic: "other", source: "Somewhere", url: "not a link" },
  ],
  notes: "Plenty of reviews.",
} satisfies OpinionsAnswer;

const fakeClaude = () =>
  vi.fn<ClaudeRunner>(async () => ({ json: { type: "result", subtype: "success", is_error: false, structured_output: ANSWER, total_cost_usd: 0.2, usage: {} }, output: "", code: 0, durationMs: 30_000 }));

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("what people say", () => {
  it("keeps only points with a usable link that isn't LinkedIn or the company's own site, and real ratings", () => {
    const kept = checkOpinions(ANSWER, "acme.example", "m", new Date("2026-11-21T10:00:00Z"));
    expect(kept.ratings).toEqual([{ site: "Glassdoor", rating: 3.9, reviews: "120 reviews", url: "https://www.glassdoor.com/Reviews/Acme-Reviews-E1.htm" }]);
    expect(kept.points.map((p) => p.source)).toEqual(["Glassdoor", "Reddit"]);
    expect(kept.thrown).toBe(4);
    expect(kept).toMatchObject({ notes: "Plenty of reviews.", model: "m", at: "2026-11-21T10:00:00.000Z" });
  });

  it("searches the web for each company, keeps the checked answer and says so", async () => {
    const id = db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs", website: "acme.example", summary: "Payments software." }).returning({ id: companies.id }).get().id;
    const claude = fakeClaude();
    queueRun(db, "opinions", { companyIds: [id] });
    await tick(db, { opinions: opinionsHandler(claude) });

    expect(claude.mock.calls[0][0]).toEqual(expect.arrayContaining(["--tools", "WebSearch"]));
    expect(claude.mock.calls[0][1]).toBe("Company: Acme, the Netherlands.\nIts website: acme.example.\nWhat it does: Payments software.");
    expect(getCompany(db, id)?.opinions?.points).toHaveLength(2);
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "1 company: 2 points found" });
    expect(db.select().from(notifications).get()).toMatchObject({ title: "What people say about Acme", href: `/companies/${id}#opinions` });
  });

  it("asks with web search alone, like the contact search", () => {
    expect(claudeArgs({ system: "s", jsonSchema: jsonSchemaOf(OpinionsAnswer), model: "m", webSearch: true })).toEqual(expect.arrayContaining(["--tools", "WebSearch", "--allowedTools", "WebSearch"]));
  });
});
