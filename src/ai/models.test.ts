import { describe, expect, it } from "vitest";
import { claudeArgs } from "@/claude/ask";
import { CLAUDE_MODELS, CODEX_MODELS, claudeModel, DEFAULT_CLAUDE_MODEL, EFFORTS } from "./models";

describe("the model lists", () => {
  it("has each model once, the default among Claude's, and only full Claude names", () => {
    for (const list of [CLAUDE_MODELS, CODEX_MODELS]) expect(new Set(list.map((m) => m.id)).size).toBe(list.length);
    expect(claudeModel(DEFAULT_CLAUDE_MODEL)).toBeDefined();
    for (const m of CLAUDE_MODELS) expect(m.id).toMatch(/^claude-[a-z0-9-]+$/);
  });

  it("gives Sonnet 4.6 no Extra high, the newer Claude models all five levels, and Codex none", () => {
    expect(claudeModel("claude-sonnet-4-6")?.efforts).not.toContain("xhigh");
    expect(claudeModel("claude-opus-5-6")?.efforts).toEqual(EFFORTS);
    for (const m of CLAUDE_MODELS) if (m.defaultEffort) expect(m.efforts).toContain(m.defaultEffort);
    for (const m of CODEX_MODELS) expect(m.efforts).toEqual([]);
  });

  it("passes the new effort levels to Claude Code as they are", () => {
    const args = claudeArgs({ system: "s", jsonSchema: {}, model: "claude-fable-5-2", effort: "xhigh" });
    expect(args.join(" ")).toContain("--effort xhigh");
    expect(args.join(" ")).toContain("--model claude-fable-5-2");
  });
});
