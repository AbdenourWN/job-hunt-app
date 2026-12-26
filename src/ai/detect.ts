/**
 * Which AIs this computer has: Claude Code, Codex and Antigravity installed (and the last two signed in), and Ollama or
 * LM Studio running with their models. Each look is short: a program that hangs counts as missing after 8 seconds.
 */
import { agyBin } from "./antigravity";
import { listModels, type Fetcher } from "./openai";
import { probe } from "./probe";

export const LOCAL_SERVERS = {
  ollama: { name: "Ollama", baseUrl: "http://localhost:11434/v1" },
  lmstudio: { name: "LM Studio", baseUrl: "http://localhost:1234/v1" },
} as const;

export interface Detected {
  claude: { installed: boolean; version: string | null };
  codex: { installed: boolean; version: string | null; signedIn: boolean };
  antigravity: { installed: boolean; version: string | null; signedIn: boolean };
  /** The models of each local server that is running, or null when it isn't. */
  local: Record<keyof typeof LOCAL_SERVERS, string[] | null>;
}

const win = process.platform === "win32";

const versionIn = (text: string) => /\d+\.\d+\.\d+/.exec(text)?.[0] ?? null;

export async function detectAis(fetcher: Fetcher = fetch): Promise<Detected> {
  const claudeBin = process.env.CLAUDE_BIN ?? (win ? "claude.exe" : "claude");
  const codexBin = process.env.CODEX_BIN ?? (win ? "codex.cmd" : "codex");
  const codexShell = win && !process.env.CODEX_BIN;
  const models = (server: keyof typeof LOCAL_SERVERS) => listModels({ baseUrl: LOCAL_SERVERS[server].baseUrl, apiKey: null }, fetcher).then((list) => list.map((m) => m.id), () => null);

  // `codex login status` and `agy login --status` exit 0 when signed in (their docs).
  const program = async (bin: string, status: string[], shell = false) => {
    const found = await probe(bin, ["--version"], { shell });
    const installed = found.code === 0;
    return { installed, version: installed ? versionIn(found.out) : null, signedIn: installed && (await probe(bin, status, { shell })).code === 0 };
  };

  const [claude, codex, antigravity, ollama, lmstudio] = await Promise.all([
    probe(claudeBin, ["--version"]),
    program(codexBin, ["login", "status"], codexShell),
    program(agyBin(), ["login", "--status"]),
    models("ollama"),
    models("lmstudio"),
  ]);
  return {
    claude: { installed: claude.code === 0, version: claude.code === 0 ? versionIn(claude.out) : null },
    codex,
    antigravity,
    local: { ollama, lmstudio },
  };
}
