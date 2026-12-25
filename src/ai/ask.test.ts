import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { claudeCalls } from "@/db/schema";
import { setSetting } from "@/db/settings";
import { MustWait } from "@/lib/must-wait";
import type { CliReply, ClaudeRunner } from "@/claude/cli";
import { nextMidnight } from "@/claude/limits";
import { askAI } from "./ask";

let db: AppDb;
const Score = z.object({ score: z.number().int().min(0).max(100), reason: z.string() });
const question = { task: "fit" as const, purpose: "fit", system: "You score fit.", prompt: "Job: … Candidate: …", schema: Score, model: "haiku" as const };

const reply = (json: Record<string, unknown> | null, output = ""): CliReply => ({ json, output, code: json ? 0 : 1, durationMs: 1200 });
const answered = (answer: unknown, extra: Record<string, unknown> = {}) =>
  reply({
    type: "result",
    subtype: "success",
    is_error: false,
    result: JSON.stringify(answer),
    structured_output: answer,
    total_cost_usd: 0.004,
    usage: { input_tokens: 900, cache_read_input_tokens: 300, cache_creation_input_tokens: 0, output_tokens: 40 },
    modelUsage: { "claude-haiku-5-5": {} },
    ...extra,
  });
const fake = (r: CliReply) => vi.fn<ClaudeRunner>(async () => r);

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("askAI", () => {
  it("returns the checked answer and records the request", async () => {
    const runner = fake(answered({ score: 72, reason: "Python and FastAPI match" }));

    expect(await askAI(db, question, runner)).toEqual({ score: 72, reason: "Python and FastAPI match" });

    const [args, prompt] = runner.mock.calls[0];
    expect(prompt).toBe("Job: … Candidate: …");
    expect(args).toEqual(expect.arrayContaining(["-p", "--disable-slash-commands", "--strict-mcp-config", "--no-session-persistence"]));
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--model") + 1]).toBe("haiku");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("You score fit.");
    const schema = JSON.parse(args[args.indexOf("--json-schema") + 1]);
    expect(schema).toMatchObject({ type: "object", required: ["score", "reason"] });
    expect(schema).not.toHaveProperty("$schema");

    expect(db.select().from(claudeCalls).all()).toEqual([
      expect.objectContaining({
        purpose: "fit",
        model: "claude-haiku-5-5",
        durationMs: 1200,
        inputTokens: 900,
        cacheReadTokens: 300,
        outputTokens: 40,
        costUsd: 0.004,
        ok: true,
        error: null,
      }),
    ]);
  });

  it("lets only the contact search search the web, and nothing else", async () => {
    const runner = fake(answered({ score: 72, reason: "ok" }));
    await askAI(db, { ...question, webSearch: true }, runner);
    const [args] = runner.mock.calls[0];
    expect(args[args.indexOf("--tools") + 1]).toBe("WebSearch");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("WebSearch");
    expect(Number(args[args.indexOf("--max-turns") + 1])).toBeGreaterThan(6);
    expect(args).toEqual(expect.arrayContaining(["--strict-mcp-config", "--disable-slash-commands"]));
  });

  it("reads the answer from the text when there is no structured output", async () => {
    const runner = fake(answered(null, { structured_output: undefined, result: '```json\n{"score": 40, "reason": "Senior role"}\n```' }));
    expect(await askAI(db, question, runner)).toEqual({ score: 40, reason: "Senior role" });
  });

  it("refuses an answer of the wrong shape, and records it as failed", async () => {
    const runner = fake(answered({ score: "high" }));

    await expect(askAI(db, question, runner)).rejects.toThrow(/expected shape/);
    expect(db.select().from(claudeCalls).get()).toMatchObject({ ok: false, error: expect.stringMatching(/expected shape/), costUsd: 0.004 });
  });

  it("makes the run wait until the limit resets", async () => {
    const runner = fake(reply({ type: "result", subtype: "success", is_error: true, result: "You've hit your session limit · resets 8:30pm (Africa/Lagos)" }));

    const err = await askAI(db, question, runner).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MustWait);
    expect((err as MustWait).until.getTime()).toBeGreaterThan(Date.now());
    expect(db.select().from(claudeCalls).get()).toMatchObject({ ok: false, error: expect.stringMatching(/session limit/) });
  });

  it("fails with what claude printed when it gives no JSON", async () => {
    const runner = fake(reply(null, "Error: not logged in"));

    await expect(askAI(db, question, runner)).rejects.toThrow("Claude could not answer: Error: not logged in");
    expect(db.select().from(claudeCalls).get()).toMatchObject({ ok: false, inputTokens: 0, costUsd: 0 });
  });

  it("sends nothing once today's cap is reached", async () => {
    setSetting(db, "dailyCapUsd", 0.01);
    db.insert(claudeCalls).values({ purpose: "fit", model: "haiku", startedAt: new Date().toISOString(), durationMs: 1, costUsd: 0.02, ok: true }).run();
    const runner = fake(answered({ score: 1, reason: "" }));

    const err = await askAI(db, question, runner).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MustWait);
    expect((err as MustWait).until).toEqual(nextMidnight());
    expect(runner).not.toHaveBeenCalled();
  });
});
