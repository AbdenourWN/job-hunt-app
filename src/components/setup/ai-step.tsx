"use client";

import { Check, CircleAlert, CircleCheck, Copy, Cpu, Download, ExternalLink, Gem, KeyRound, Loader2, RefreshCw, Sparkles, SquareTerminal, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import type { Detected } from "@/ai/detect";
import type { ModelInfo } from "@/ai/models";
import { lookForAis } from "@/app/ai-actions";
import { saveAiStep, tryAi, type Tried } from "@/app/setup-actions";
import { TONES, type Tone } from "@/components/bits";
import { apiItem, ModelPicker } from "@/components/model-picker";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { BIG_INPUT, BIG_OUTLINE, Hint, Pill, StepPage, useStep } from "./step";

/** The AIs that answer through a program of their company's, with your account there. */
const PROGRAMS = ["claude", "codex", "antigravity"] as const;
type Program = (typeof PROGRAMS)[number];
type Kind = Program | "key" | "local";
const isProgram = (kind: string): kind is Program => (PROGRAMS as readonly string[]).includes(kind);

/** Two full rows from small tablets up: the three accounts, then the two other ways. */
const CARDS: { kind: Kind; icon: LucideIcon; name: string; about: string }[] = [
  { kind: "claude", icon: Sparkles, name: "Claude", about: "Your Claude account, web search included" },
  { kind: "codex", icon: SquareTerminal, name: "ChatGPT", about: "Your ChatGPT account, through Codex" },
  { kind: "antigravity", icon: Gem, name: "Gemini", about: "Your Google account, through Antigravity" },
  { kind: "key", icon: KeyRound, name: "An API key", about: "Claude, OpenAI, Gemini or OpenRouter" },
  { kind: "local", icon: Cpu, name: "On this computer", about: "Free and private, but slower" },
];

interface Api {
  id: string;
  name: string;
  baseUrl: string;
  keys?: string;
  pays: string;
}
const APIS: Api[] = [
  { id: "claude", name: "Claude", baseUrl: "https://api.anthropic.com/v1", keys: "https://platform.claude.com/settings/keys", pays: "You pay Claude for each request." },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", keys: "https://platform.openai.com/api-keys", pays: "You pay OpenAI for each request." },
  { id: "gemini", name: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keys: "https://aistudio.google.com/apikey", pays: "Google bills it, or counts it in your free use." },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keys: "https://openrouter.ai/settings/keys", pays: "OpenRouter bills each request. Some models are free." },
  { id: "other", name: "Other", baseUrl: "", pays: "For any address that speaks the OpenAI chat format." },
];
const LOCALS = [
  { id: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1" },
  { id: "lmstudio", name: "LM Studio", baseUrl: "http://localhost:1234/v1" },
] as const;

/** The AI in use now, as the page may see it: never its key, only the last 4 characters. */
export interface AiNow {
  provider: string;
  model: string;
  /** It has answered before. */
  works: boolean;
}
export interface SavedApi {
  id: string;
  baseUrl: string;
  keyEnd: string | null;
}

export function AiStep({ now, apis, windows, back, next, label }: { now: AiNow; apis: SavedApi[]; windows: boolean; back: string | null; next: string; label?: string }) {
  const mine = apis.find((a) => a.id === now.provider);
  const localNow = LOCALS.find((l) => l.baseUrl === mine?.baseUrl);
  const [kind, setKind] = useState<Kind>(isProgram(now.provider) ? now.provider : localNow ? "local" : mine ? "key" : "claude");
  const known = APIS.find((a) => a.baseUrl && a.baseUrl === mine?.baseUrl);
  const [apiId, setApiId] = useState(kind === "key" ? (known?.id ?? "other") : "claude");
  const [localId, setLocalId] = useState<string>(localNow?.id ?? "ollama");
  const [address, setAddress] = useState(mine && !known && !localNow ? mine.baseUrl : "");
  const [key, setKey] = useState("");
  // What each AI answered to its test, so switching cards keeps it.
  const [tried, setTried] = useState<Record<string, Tried>>(now.works ? { [mine ? mine.baseUrl : now.provider]: { ok: true, provider: now.provider, model: now.model, message: "" } } : {});
  const [picked, setPicked] = useState<Record<string, string>>(mine ? { [mine.baseUrl]: now.model } : {});
  const [listed, setListed] = useState<Record<string, ModelInfo[]>>({});
  const [found, setFound] = useState<Detected | null>(null);
  const [looking, startLook] = useTransition();
  const [testing, startTest] = useTransition();

  useEffect(() => {
    let here = true;
    lookForAis().then((d) => here && setFound(d), () => {});
    return () => void (here = false);
  }, []);
  const look = () => startLook(async () => setFound(await lookForAis()));

  const api = APIS.find((a) => a.id === apiId)!;
  const local = LOCALS.find((l) => l.id === localId)!;
  const baseUrl = (kind === "local" ? local.baseUrl : api.baseUrl || address.trim()).replace(/\/+$/, "");
  const at = isProgram(kind) ? kind : baseUrl;
  const result = tried[at] as Tried | undefined;
  const model = picked[at] ?? (result?.ok ? result.model : "");
  const name = kind === "claude" ? "Claude" : kind === "codex" ? "Codex" : kind === "antigravity" ? "Antigravity" : kind === "local" ? local.name : api.id === "other" ? "The AI" : api.name;
  const drop = () => setTried((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== at)));

  const step = useStep("ai", async () => (result?.ok ? saveAiStep({ provider: result.provider, model: result.model }) : [{ field: "ai-test", text: `Test ${name === "The AI" ? "your AI" : name} first, so you know it answers.` }]), next);

  const test = () =>
    startTest(async () => {
      step.clear("ai-test");
      let r: Tried;
      try {
        r = await tryAi(isProgram(kind) ? { kind } : { kind: "api", name: kind === "local" ? local.name : api.id === "other" ? "" : `${api.name} API`, baseUrl, key: kind === "local" ? "" : key, model });
      } catch {
        r = { ok: false, message: "The test couldn't run. Try again." };
      }
      setTried((all) => ({ ...all, [at]: r }));
      if (!r.ok && r.models) setListed((all) => ({ ...all, [at]: r.models! }));
    });

  const testButton = (disabled = false) => (
    <button id="ai-test" type="button" onClick={test} disabled={testing || disabled} className={cn(BIG_OUTLINE, "shrink-0")}>
      {testing ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Zap className="size-4" aria-hidden="true" />}
      {testing ? "Asking…" : result ? "Test again" : `Test ${kind === "key" || kind === "local" ? "it" : name}`}
    </button>
  );
  const models = listed[at] ?? (kind === "local" && found?.local[local.id] ? found.local[local.id]!.map((id) => ({ id, name: null, free: false, inPerM: null, outPerM: null, context: null, efforts: [], defaultEffort: null })) : []);
  const modelPicker = (
    <div className="grid gap-2">
      <label htmlFor="ai-model" className="text-[15px] font-semibold">
        Model
      </label>
      <div className="[&_input]:h-12 [&_input]:rounded-[10px] [&_input]:px-3.5 [&_input]:text-base">
        <ModelPicker id="ai-model" items={models.map(apiItem)} value={model} onChange={(m) => (setPicked((all) => ({ ...all, [at]: m })), drop())} placeholder={models.length ? "Pick a model, or type to search" : "Test it to see its models"} />
      </div>
    </div>
  );
  const saved = apis.find((a) => a.baseUrl === baseUrl);
  const program = isProgram(kind) ? found?.[kind] : undefined;

  return (
    <StepPage title="Which AI should help you?" lead="It reads job ads and writes your CV and letters. You can change it later." step={step} back={back} label={label} hint={!result?.ok && <Hint>Test your AI to continue.</Hint>}>
      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <legend className="sr-only">Your AI</legend>
        {CARDS.map(({ kind: k, icon: Icon, name: title, about }) => (
          <label key={k} className={cn("relative grid cursor-pointer content-start gap-1 rounded-2xl border p-4 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/60", isProgram(k) ? "sm:col-span-2" : "sm:col-span-3", kind === k ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-card hover:border-primary/40")}>
            <input type="radio" name="ai-kind" value={k} checked={kind === k} onChange={() => (setKind(k), step.clear("ai-test"))} className="sr-only" />
            <span className="mb-2 flex items-center justify-between">
              <Icon className={cn("size-5", kind === k ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <span aria-hidden="true" className={cn("grid size-5.5 place-items-center rounded-full border", kind === k ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                {kind === k && <Check className="size-3.5" strokeWidth={3} />}
              </span>
            </span>
            <span className="text-base font-semibold">{title}</span>
            <span className="text-sm leading-snug text-muted-foreground">{about}</span>
          </label>
        ))}
      </fieldset>

      <section aria-labelledby="ai-panel" className="-mt-3 grid gap-5 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ai-panel" className="text-[17px] font-semibold">
            {kind === "claude" ? "Set up Claude" : kind === "codex" ? "Set up ChatGPT" : kind === "antigravity" ? "Set up Gemini" : kind === "key" ? "Set up your API key" : "Set up an AI on this computer"}
          </h2>
          {isProgram(kind) &&
            (!found || looking ? (
              <Badge tone="gray" icon={Loader2} spin>
                Looking for it
              </Badge>
            ) : program?.installed ? (
              <Badge tone="green" icon={Check}>
                {`Installed${program.version ? ` · ${program.version}` : ""}`}
              </Badge>
            ) : (
              <Badge tone="orange" icon={Download}>
                Not installed yet
              </Badge>
            ))}
        </div>

        {kind === "claude" && (
          <ol className="grid gap-4">
            {!found?.claude.installed && (
              <Numbered n={1} text={windows ? "Open PowerShell and paste this to install it." : "Open a terminal and paste this to install it."}>
                <Command text={windows ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash"} />
              </Numbered>
            )}
            <Numbered n={found?.claude.installed ? 1 : 2} text={<>Open a new {windows ? "PowerShell window" : "terminal"}, type <b className="font-mono">claude</b>, and sign in. Skip this if you already did.</>} />
            <Numbered n={found?.claude.installed ? 2 : 3} text="Come back here and test it.">
              <TestRow button={testButton()}>
                <Outside href="https://code.claude.com/docs/en/legal-and-compliance">Plan or API key? What to know</Outside>
              </TestRow>
            </Numbered>
          </ol>
        )}

        {kind === "codex" && (
          <ol className="grid gap-4">
            {!found?.codex.installed && (
              <Numbered n={1} text="Install Codex, OpenAI's program, from its page.">
                <Outside href="https://learn.chatgpt.com/docs/codex/cli">How to install Codex</Outside>
              </Numbered>
            )}
            <Numbered n={found?.codex.installed ? 1 : 2} text={found?.codex.signedIn ? "You're signed in." : <>Open a new {windows ? "PowerShell window" : "terminal"}, type <b className="font-mono">codex</b>, and sign in with ChatGPT.</>} />
            <Numbered n={found?.codex.installed ? 2 : 3} text="Come back here and test it.">
              <TestRow button={testButton()} />
            </Numbered>
          </ol>
        )}

        {kind === "antigravity" && (
          <ol className="grid gap-4">
            {!found?.antigravity.installed && (
              <Numbered n={1} text={`${windows ? "Open PowerShell" : "Open a terminal"} and paste this to install Antigravity CLI, Google's program.`}>
                <Command text={windows ? "irm https://antigravity.google/cli/install.ps1 | iex" : "curl -fsSL https://antigravity.google/cli/install.sh | bash"} />
              </Numbered>
            )}
            <Numbered n={found?.antigravity.installed ? 1 : 2} text={found?.antigravity.signedIn ? "You're signed in." : <>Open a new {windows ? "PowerShell window" : "terminal"}, type <b className="font-mono">agy login</b>, and sign in with Google.</>}>
              <p className="text-sm text-muted-foreground">
                Google may use what you send to improve its models. To stop that, type <b className="font-mono">agy</b>, then <b className="font-mono">/config</b>, and switch off Enable Telemetry.
              </p>
            </Numbered>
            <Numbered n={found?.antigravity.installed ? 2 : 3} text="Come back here and test it.">
              <TestRow button={testButton()}>
                <Outside href="https://antigravity.google/docs/faq">What Google allows</Outside>
              </TestRow>
            </Numbered>
          </ol>
        )}

        {kind === "key" && (
          <>
            <div role="group" aria-label="Whose key" className="flex flex-wrap gap-2.5">
              {APIS.map((a) => (
                <Pill key={a.id} on={apiId === a.id} onClick={() => (setApiId(a.id), setKey(""), step.clear("ai-test"))}>
                  {a.name}
                </Pill>
              ))}
            </div>
            {api.id === "other" && (
              <div className="grid gap-2">
                <label htmlFor="ai-address" className="text-[15px] font-semibold">
                  Its address
                </label>
                <Input id="ai-address" type="url" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://…/v1" className={BIG_INPUT} />
              </div>
            )}
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="ai-key" className="text-[15px] font-semibold">
                  {api.id === "other" ? "Its key" : `Your ${api.name} key`}
                  {api.id === "other" && <span className="font-normal text-muted-foreground"> if it needs one</span>}
                </label>
                {api.keys && <Outside href={api.keys}>Get a key</Outside>}
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Input
                  id="ai-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => (setKey(e.target.value), drop())}
                  placeholder={saved?.keyEnd ? `Saved: •••• ${saved.keyEnd}` : "Paste it here"}
                  aria-describedby="ai-key-hint"
                  className={BIG_INPUT}
                />
                <div className="[&>button]:h-12 [&>button]:w-full">{testButton(!baseUrl || (!key.trim() && !saved && api.id !== "other"))}</div>
              </div>
              <p id="ai-key-hint" className="text-sm text-muted-foreground">
                It stays on this computer. {api.pays}
              </p>
            </div>
            {(models.length > 0 || model || (api.id !== "claude" && result)) && modelPicker}
          </>
        )}

        {kind === "local" &&
          (found && (found.local.ollama || found.local.lmstudio) ? (
            <>
              <div role="group" aria-label="Which program" className="flex flex-wrap gap-2.5">
                {LOCALS.filter((l) => found.local[l.id]).map((l) => (
                  <Pill key={l.id} on={localId === l.id} onClick={() => (setLocalId(l.id), step.clear("ai-test"))}>
                    {l.name}
                  </Pill>
                ))}
              </div>
              {found.local[local.id] ? (
                <>
                  {modelPicker}
                  <TestRow button={testButton(!model)}>
                    <span className="text-sm text-muted-foreground">Small models make more mistakes.</span>
                  </TestRow>
                </>
              ) : (
                <p className="text-[15px] text-muted-foreground">Pick the program that is running.</p>
              )}
            </>
          ) : (
            <ol className="grid gap-4">
              <Numbered n={1} text="Install one of these and download a model in it.">
                <span className="flex flex-wrap gap-5">
                  <Outside href="https://ollama.com/download">Ollama</Outside>
                  <Outside href="https://lmstudio.ai">LM Studio</Outside>
                </span>
              </Numbered>
              <Numbered n={2} text="Start it. In LM Studio, start its server too." />
              <Numbered n={3} text="Come back here.">
                <button id="ai-test" type="button" onClick={look} disabled={looking || !found} className={cn(BIG_OUTLINE, "w-fit")}>
                  <RefreshCw className={cn("size-4", (looking || !found) && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
                  {looking || !found ? "Looking…" : "Look for it"}
                </button>
              </Numbered>
            </ol>
          ))}

        {isProgram(kind) && found && !program?.installed && !result?.ok && (
          <button type="button" onClick={look} disabled={looking} className="flex min-h-11 w-fit items-center gap-2 rounded-lg text-sm font-medium text-primary hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <RefreshCw className={cn("size-4", looking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            I installed it, look again
          </button>
        )}

        <div role="status" className="empty:hidden">
          {result && !testing && (
            <p className={cn("flex items-start gap-2.5 rounded-xl px-4 py-3 text-[15px]", result.ok ? TONES.green : "models" in result && result.models?.length ? TONES.blue : TONES.red)}>
              {result.ok ? <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />}
              <span className="min-w-0 break-words">{result.ok ? <span className="font-medium">{name} answered. Your AI is ready.</span> : result.message}</span>
            </p>
          )}
        </div>
      </section>

      {!(kind === "claude" || (kind === "key" && api.id === "claude")) && (
        <p className="-mt-3 text-sm text-muted-foreground">Finding people to write to and reading company reviews need a web search, which only Claude can do here. Everything else works with this AI.</p>
      )}
    </StepPage>
  );
}

function Badge({ tone, icon: Icon, spin, children }: { tone: Tone; icon: LucideIcon; spin?: boolean; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold", TONES[tone])}>
      <Icon className={cn("size-3.5", spin && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {children}
    </span>
  );
}

function Numbered({ n, text, children }: { n: number; text: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold tabular-nums">
        {n}
      </span>
      <div className="grid min-w-0 flex-1 gap-2.5 pt-0.5">
        <p className="text-[15px]">{text}</p>
        {children}
      </div>
    </li>
  );
}

function TestRow({ button, children }: { button: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {button}
      <span className="text-sm text-muted-foreground">Sends one short question.</span>
      <span className="sm:ml-auto">{children}</span>
    </div>
  );
}

function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
      {children}
      <ExternalLink className="size-3.5" aria-hidden="true" />
      <span className="sr-only">(opens in your browser)</span>
    </a>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-[10px] border bg-background py-1 pr-1 pl-3.5">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-sm whitespace-nowrap">{text}</code>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 2000)), () => {})}
        className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {copied ? <Check className="size-4 text-(--tone-green-fg)" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        <span role="status">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
