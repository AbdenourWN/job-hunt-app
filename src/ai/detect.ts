/**
 * Which AIs this computer has: Claude Code and Codex installed (and Codex signed in), and Ollama or LM Studio
 * running with their models. Each look is short: a program that hangs counts as missing after 8 seconds.
 */
import { execFile } from "node:child_process";
import { listModels, type Fetcher } from "./openai";

export const LOCAL_SERVERS = {
  ollama: { name: "Ollama", baseUrl: "http://localhost:11434/v1" },
  lmstudio: { name: "LM Studio", baseUrl: "http://localhost:1234/v1" },
} as const;

export interface Detected {
  claude: { installed: boolean; version: string | null };
  codex: { installed: boolean; version: string | null; signedIn: boolean };
  /** The models of each local server that is running, or null when it isn't. */
  local: Record<keyof typeof LOCAL_SERVERS, string[] | null>;
}

const win = process.platform === "win32";

/** Runs a program briefly: its exit code and output, or code null when it isn't there or hangs. */
function probe(bin: string, args: string[], shell = false): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    execFile(shell ? `"${bin}"` : bin, args, { timeout: 8000, windowsHide: true, shell }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : null) : 0;
      resolve({ code, out: `${stdout}\n${stderr}`.trim() });
    });
  });
}

const versionIn = (text: string) => /\d+\.\d+\.\d+/.exec(text)?.[0] ?? null;

export async function detectAis(fetcher: Fetcher = fetch): Promise<Detected> {
  const claudeBin = process.env.CLAUDE_BIN ?? (win ? "claude.exe" : "claude");
  const codexBin = process.env.CODEX_BIN ?? (win ? "codex.cmd" : "codex");
  const codexShell = win && !process.env.CODEX_BIN;
  const models = (server: keyof typeof LOCAL_SERVERS) => listModels({ baseUrl: LOCAL_SERVERS[server].baseUrl, apiKey: null }, fetcher).then((list) => list.map((m) => m.id), () => null);

  const [claude, codex, ollama, lmstudio] = await Promise.all([probe(claudeBin, ["--version"]), probe(codexBin, ["--version"], codexShell), models("ollama"), models("lmstudio")]);
  // `codex login status` exits 0 when signed in (its docs).
  const signedIn = codex.code === 0 ? (await probe(codexBin, ["login", "status"], codexShell)).code === 0 : false;
  return {
    claude: { installed: claude.code === 0, version: claude.code === 0 ? versionIn(claude.out) : null },
    codex: { installed: codex.code === 0, version: codex.code === 0 ? versionIn(codex.out) : null, signedIn },
    local: { ollama, lmstudio },
  };
}
