import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** What one `claude -p --output-format json` run gave back. */
export interface CliReply {
  /** The JSON object claude printed, when it printed one. */
  json: Record<string, unknown> | null;
  /** The end of everything it printed, for the error when there is no JSON. */
  output: string;
  code: number | null;
  durationMs: number;
}

/** Runs claude with these arguments and the prompt on stdin. Tests swap in a fake. */
export type ClaudeRunner = (args: string[], prompt: string, cwd?: string) => Promise<CliReply>;

/** An empty folder claude runs in, so no CLAUDE.md, project memory or project settings get attached. */
export const NEUTRAL_DIR = path.join(os.tmpdir(), "job-hunt-claude");

const TIMEOUT_MS = 5 * 60_000;

// Started directly, never through a shell: a Windows shell would mangle the JSON schema argument.
const BIN = process.env.CLAUDE_BIN ?? (process.platform === "win32" ? "claude.exe" : "claude");

/**
 * A runner for this program: Claude Code, or Codex (src/ai/codex.ts). `shell` is for a program npm installs on Windows
 * as a .cmd file, which Node starts only through a shell: each argument is then quoted (none may hold a quote).
 */
export const runnerFor = (bin: string, name: string, opts: { shell?: boolean } = {}): ClaudeRunner => (args, prompt, cwd = NEUTRAL_DIR) =>
  new Promise((resolve) => {
    mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const child = opts.shell
      ? spawn(`"${bin}"`, args.map((a) => `"${a.replace(/"/g, "")}"`), { cwd, windowsHide: true, shell: true })
      : spawn(bin, args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, TIMEOUT_MS);
    const finish = (code: number | null, extra = "") => {
      clearTimeout(timer);
      const note = timedOut ? `\n${name} did not answer within 5 minutes.` : extra;
      resolve({ json: lastJson(stdout), output: `${stdout}\n${stderr}${note}`.trim().slice(-2000), code, durationMs: Date.now() - started });
    };
    child.on("error", (err) => finish(null, `\n${err.message}`));
    child.on("close", (code) => finish(code));
    // The prompt goes in on stdin: no length limit and no quoting rules. A claude that exits early closes it.
    child.stdin.on("error", () => {});
    child.stdin.end(prompt, "utf8");
  });

export const runClaude = runnerFor(BIN, "claude");

/** The JSON object claude printed: the whole output, or else its last line that is one. */
export function lastJson(text: string): Record<string, unknown> | null {
  const candidates = [text.trim(), ...text.trim().split(/\r?\n/).reverse()];
  for (const candidate of candidates) {
    if (!candidate.startsWith("{")) continue;
    try {
      return JSON.parse(candidate) as Record<string, unknown>;
    } catch {
      // not this one
    }
  }
  return null;
}
