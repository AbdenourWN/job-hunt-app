/** Runs a program briefly, to see whether it is there and what it says. */
import { execFile } from "node:child_process";

/** Its exit code and output, or code null when it isn't there or takes longer than `ms`. */
export function probe(bin: string, args: string[], { shell = false, ms = 8000 } = {}): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = execFile(shell ? `"${bin}"` : bin, args, { timeout: ms, windowsHide: true, shell }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : null) : 0;
      resolve({ code, out: `${stdout}\n${stderr}`.trim() });
    });
    // Nothing is typed: a program that reads its input isn't kept waiting for it.
    child.stdin?.on("error", () => {}).end();
  });
}
