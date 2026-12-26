"use client";

import { Bot, Check, CircleAlert, Cpu, Gem, Globe, Loader2, Plus, RefreshCw, Save, Search, Server, Sparkles, SquareTerminal, Trash2, X, Zap, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { lookForAis, modelsOf, removeApiProvider, saveApiProvider, saveSpending, saveTaskAi, testAi } from "@/app/ai-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Detected } from "@/ai/detect";
import { CLAUDE_MODELS, CODEX_MODELS, claudeModel, DEFAULT_CLAUDE_MODEL, EFFORT_LABELS, EFFORTS, type Effort, type ModelInfo } from "@/ai/models";
import { isClaudeApi } from "@/ai/prices";
import type { AiTask } from "@/db/settings";
import { cn } from "@/lib/utils";
import { apiItem, knownItem, ModelPicker } from "./model-picker";
import { SaveRow, useSave, useSavedValue } from "./settings-forms";

/** An AI you added, as the screen may see it: never the key, only its last 4 characters. */
export interface ProviderView {
  id: string;
  name: string;
  baseUrl: string;
  keyEnd: string | null;
}

export interface TaskView {
  task: AiTask;
  provider: string;
  model: string;
  effort: Effort | null;
}

const CLAUDE_ITEMS = CLAUDE_MODELS.map((m) => ({ value: m.id, label: m.label }));
const CODEX_ITEMS = CODEX_MODELS.map(knownItem);

const TASKS: Record<AiTask, { title: string; what: string; web?: boolean }> = {
  fit: { title: "Fit check", what: "Scores jobs against your profile, 15 a request." },
  draft: { title: "Drafts", what: "A job's CV lines and form answers, and their fixes." },
  fill: { title: "Form filling", what: "The form questions your saved answers don't cover." },
  gmail: { title: "Gmail", what: "Sorts the emails about your applications." },
  contact: { title: "Contact search", what: "Finds people at a company, and companies when you pick Web search. Searches the web.", web: true },
  message: { title: "Messages", what: "Emails and notes to the people found." },
  company: { title: "Companies", what: "Names employers you may like and researches them." },
  opinions: { title: "What people say", what: "Reviews of working there. Searches the web.", web: true },
  resume: { title: "Resume import", what: "Reads a resume into a draft CV and profile for you to check." },
  search: { title: "Search helper", what: "Suggests the job titles and levels to search for, from your resume." },
};

interface Preset {
  key: string;
  name: string;
  baseUrl: string;
  icon: LucideIcon;
  needsKey: boolean;
  hint: string;
}

const PRESETS: Preset[] = [
  { key: "claude-api", name: "Claude API", baseUrl: "https://api.anthropic.com/v1", icon: Sparkles, needsKey: true, hint: "A key from platform.claude.com, without the claude program. You pay for each request, apart from any Claude plan. It can search the web, and the daily cap counts it." },
  { key: "openai-api", name: "OpenAI API", baseUrl: "https://api.openai.com/v1", icon: Bot, needsKey: true, hint: "A key from platform.openai.com, without the codex program. You pay for each request, apart from any ChatGPT plan. The daily cap counts it." },
  { key: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", icon: Globe, needsKey: true, hint: "Hundreds of models with one key, some free. It reports each request's price, so the daily cap counts it." },
  { key: "gemini", name: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", icon: Gem, needsKey: true, hint: "A Gemini API key from Google AI Studio. Google's OpenAI-style access is still in beta." },
  { key: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1", icon: Cpu, needsKey: false, hint: "Models on this computer: free and private, slower, and smaller models make more mistakes." },
  { key: "lmstudio", name: "LM Studio", baseUrl: "http://localhost:1234/v1", icon: Cpu, needsKey: false, hint: "Models on this computer. Start its server first. Models under 7B may not answer in a set shape." },
  { key: "custom", name: "", baseUrl: "", icon: Server, needsKey: false, hint: "Any address that speaks the OpenAI chat format." },
];

const iconOf = (p: Pick<ProviderView, "baseUrl">): LucideIcon => PRESETS.find((x) => x.baseUrl && p.baseUrl.startsWith(x.baseUrl))?.icon ?? Server;

/** A small status: an icon and words, never colour alone. */
function Status({ tone, children, busy }: { tone: "green" | "orange" | "red" | "muted"; children: ReactNode; busy?: boolean }) {
  const Icon = busy ? Loader2 : tone === "green" ? Check : tone === "muted" ? CircleAlert : CircleAlert;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "green" && "bg-(--tone-green-bg) text-(--tone-green-fg)",
        tone === "orange" && "bg-(--tone-orange-bg) text-(--tone-orange-fg)",
        tone === "red" && "bg-(--tone-red-bg) text-(--tone-red-fg)",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      <Icon className={cn("size-3.5", busy && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {children}
    </span>
  );
}

function Tile({ icon: Icon, on = true }: { icon: LucideIcon; on?: boolean }) {
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-200", on ? "bg-brand text-primary-foreground shadow-sm" : "bg-muted text-muted-foreground")}>
      <Icon className="size-4.5" aria-hidden="true" />
    </span>
  );
}

function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <li className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-muted/30 p-3.5", className)}>{children}</li>;
}

/** Press once to ask, again within 4 s to do it. */
function useTwoPress() {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(t);
  }, [asking]);
  return { asking, press: (act: () => void) => (asking ? (setAsking(false), act()) : setAsking(true)) };
}

function AddedProvider({ p }: { p: ProviderView }) {
  const [check, setCheck] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const remove = useTwoPress();
  const [moved, setMoved] = useState<string | null>(null);
  if (editing) return <ProviderForm initial={p} onDone={() => setEditing(false)} />;
  return (
    <Row>
      <Tile icon={iconOf(p)} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{p.name}</p>
        <p className="truncate text-sm text-muted-foreground">
          {p.baseUrl} · {p.keyEnd ? `key ••••${p.keyEnd}` : "no key"}
        </p>
        <p role="status" className="mt-1 empty:hidden">
          {check && <Status tone={check.tone}>{check.text}</Status>}
          {moved && <span className="text-xs text-muted-foreground">{moved}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await modelsOf(p.id);
              setCheck("error" in r ? { tone: "red", text: `Doesn't work: ${r.error}` } : { tone: "green", text: `Works · ${r.models.length} model${r.models.length === 1 ? "" : "s"} that answer in a set shape` });
            })
          }
        >
          {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
          Check
        </Button>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={remove.asking ? "text-(--tone-red-fg)" : ""}
          onClick={() =>
            remove.press(() =>
              start(async () => {
                const tasks = await removeApiProvider(p.id);
                if (tasks.length) setMoved(`${tasks.map((t) => TASKS[t].title).join(", ")} went back to Claude.`);
              }),
            )
          }
        >
          <Trash2 aria-hidden="true" />
          {remove.asking ? "Press again to remove" : "Remove"}
        </Button>
      </div>
    </Row>
  );
}

/** Adds an AI from a preset, or changes one: name, address and key. */
function ProviderForm({ initial, onDone }: { initial?: ProviderView; onDone: () => void }) {
  const [preset, setPreset] = useState<Preset>(initial ? (PRESETS.find((x) => x.baseUrl && initial.baseUrl.startsWith(x.baseUrl)) ?? PRESETS.find((x) => x.key === "custom")!) : PRESETS[0]);
  const [name, setName] = useState(initial?.name ?? PRESETS[0].name);
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? PRESETS[0].baseUrl);
  const [apiKey, setApiKey] = useState("");
  const save = useSave();
  const pick = (p: Preset) => {
    setPreset(p);
    setName(p.name);
    setBaseUrl(p.baseUrl);
  };
  return (
    <li className="animate-rise rounded-xl border border-(--brand-1)/30 bg-(--glow) p-4">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.run(async () => {
            await saveApiProvider({ id: initial?.id, name, baseUrl, apiKey: apiKey.trim() });
            onDone();
          });
        }}
      >
        {!initial && (
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Which AI</legend>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Button key={p.key} type="button" variant={preset.key === p.key ? "default" : "outline"} size="sm" aria-pressed={preset.key === p.key} onClick={() => pick(p)} className={preset.key === p.key ? "bg-brand text-primary-foreground hover:bg-brand hover:brightness-110" : ""}>
                  <p.icon aria-hidden="true" />
                  {p.name || "Custom"}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <p className="text-sm text-muted-foreground">{preset.hint}</p>
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <div className="grid gap-1.5">
            <Label htmlFor="ai-name">Name</Label>
            <Input id="ai-name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ai-url">Address</Label>
            <Input id="ai-url" required type="url" placeholder="https://…/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ai-key">API key{preset.needsKey ? "" : " (if it needs one)"}</Label>
          <Input
            id="ai-key"
            type="password"
            autoComplete="off"
            required={preset.needsKey && !initial?.keyEnd}
            placeholder={initial?.keyEnd ? `Saved: ••••${initial.keyEnd}. Leave empty to keep it.` : ""}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Kept in this computer&apos;s database only (data/, never uploaded). The screen shows its last 4 characters.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SaveRow {...save} />
          <Button type="button" variant="ghost" onClick={onDone}>
            <X aria-hidden="true" />
            Cancel
          </Button>
        </div>
      </form>
    </li>
  );
}

/** The built-in AIs and the ones you added, with what this computer has. */
export function AiProviders({ providers }: { providers: ProviderView[] }) {
  const [found, setFound] = useState<Detected | null>(null);
  const [looking, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const look = useCallback(() => start(async () => setFound(await lookForAis())), []);
  useEffect(() => look(), [look]);

  const codex = found?.codex;
  const agy = found?.antigravity;
  const added = (baseUrl: string) => providers.some((p) => p.baseUrl.startsWith(baseUrl));
  const local = (["ollama", "lmstudio"] as const).filter((k) => found?.local[k] && !added(PRESETS.find((p) => p.key === k)!.baseUrl));

  return (
    <div className="grid gap-5">
      <section className="grid gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Built in</h3>
          <Button variant="ghost" size="sm" disabled={looking} onClick={look}>
            <RefreshCw className={cn(looking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            Look again
          </Button>
        </div>
        <ul className="grid gap-2">
          <Row>
            <Tile icon={Sparkles} on={found?.claude.installed !== false} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Claude Code</p>
              <p className="text-sm text-muted-foreground">Your Claude login or API key, through the claude program. Only Claude searches the web here: this way, or by a Claude API key.</p>
            </div>
            <span role="status">
              {!found ? <Status tone="muted" busy>Looking</Status> : found.claude.installed ? <Status tone="green">Installed{found.claude.version ? ` · ${found.claude.version}` : ""}</Status> : <Status tone="red">Not found on this computer</Status>}
            </span>
          </Row>
          <Row>
            <Tile icon={SquareTerminal} on={!!codex?.signedIn} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Codex</p>
              <p className="text-sm text-muted-foreground">
                Your ChatGPT login or API key, through the codex program. It reports tokens, not prices: the daily cap doesn&apos;t count it.
                {codex && !codex.installed && (
                  <>
                    {" "}
                    To add it: <code className="rounded bg-muted px-1">npm install -g @openai/codex</code>, then <code className="rounded bg-muted px-1">codex login</code>.
                  </>
                )}
                {codex?.installed && !codex.signedIn && (
                  <>
                    {" "}
                    Sign in: run <code className="rounded bg-muted px-1">codex login</code> in a terminal.
                  </>
                )}
              </p>
            </div>
            <span role="status">
              {!codex ? <Status tone="muted" busy>Looking</Status> : codex.signedIn ? <Status tone="green">Signed in{codex.version ? ` · ${codex.version}` : ""}</Status> : codex.installed ? <Status tone="orange">Installed, not signed in</Status> : <Status tone="muted">Not installed</Status>}
            </span>
          </Row>
          <Row>
            <Tile icon={Gem} on={!!agy?.signedIn} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Antigravity</p>
              <p className="text-sm text-muted-foreground">
                Gemini with your Google login, through Google&apos;s agy program. It reports tokens, not prices: the daily cap doesn&apos;t count it.
                {agy && !agy.installed && (
                  <>
                    {" "}
                    To add it, follow{" "}
                    <a href="https://antigravity.google/docs/getting-started?tab=cli" target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                      Google&apos;s guide ↗
                    </a>
                    , then run <code className="rounded bg-muted px-1">agy login</code> in a terminal.
                  </>
                )}
                {agy?.installed && !agy.signedIn && (
                  <>
                    {" "}
                    Sign in: run <code className="rounded bg-muted px-1">agy login</code> in a terminal.
                  </>
                )}
              </p>
            </div>
            <span role="status">
              {!agy ? <Status tone="muted" busy>Looking</Status> : agy.signedIn ? <Status tone="green">Signed in{agy.version ? ` · ${agy.version}` : ""}</Status> : agy.installed ? <Status tone="orange">Installed, not signed in</Status> : <Status tone="muted">Not installed</Status>}
            </span>
          </Row>
        </ul>
      </section>

      <section className="grid gap-2.5">
        <h3 className="text-sm font-semibold">Added by you</h3>
        <ul className="grid gap-2">
          {local.map((k) => {
            const preset = PRESETS.find((p) => p.key === k)!;
            return (
              <Row key={k} className="border-dashed">
                <Tile icon={Zap} />
                <p className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">{preset.name} is running</span> with {found!.local[k]!.length} model{found!.local[k]!.length === 1 ? "" : "s"}.
                </p>
                <Button size="sm" className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110" onClick={() => start(async () => void (await saveApiProvider({ name: preset.name, baseUrl: preset.baseUrl, apiKey: null })))}>
                  <Plus aria-hidden="true" />
                  Add {preset.name}
                </Button>
              </Row>
            );
          })}
          {providers.map((p) => (
            <AddedProvider key={p.id} p={p} />
          ))}
          {adding ? (
            <ProviderForm onDone={() => setAdding(false)} />
          ) : (
            <li>
              <Button variant="outline" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                Add an AI
              </Button>
            </li>
          )}
          {!providers.length && !local.length && !adding && <li className="text-sm text-muted-foreground">None yet. Claude or OpenAI by API key, OpenRouter, Gemini, Ollama, LM Studio or any OpenAI-style address.</li>}
        </ul>
      </section>
    </div>
  );
}

type AiKind = "claude" | "codex" | "antigravity" | "api";
const kindOf = (provider: string): AiKind => (provider === "claude" || provider === "codex" || provider === "antigravity" ? provider : "api");

/** The effort levels a row can offer, and what "default" means there. */
function effortChoices(kind: AiKind, model: string, info: ModelInfo | undefined): { levels: readonly Effort[]; fallback: string } {
  if (kind === "claude") {
    const m = claudeModel(model);
    return { levels: m?.efforts ?? EFFORTS, fallback: `Claude's default${m?.defaultEffort ? ` (${EFFORT_LABELS[m.defaultEffort]})` : ""}` };
  }
  // A Claude model's levels are known even while its list loads.
  const known = kind === "api" ? (info ?? claudeModel(model)) : undefined;
  if (known?.efforts.length) return { levels: known.efforts, fallback: `The model's default${known.defaultEffort ? ` (${EFFORT_LABELS[known.defaultEffort]})` : ""}` };
  return { levels: [], fallback: "" };
}

function TaskRow({ initial, providers }: { initial: TaskView; providers: ProviderView[] }) {
  const info = TASKS[initial.task];
  const [models, setModels] = useState<Record<string, ModelInfo[] | "failed">>({});
  const [result, setResult] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [v, setV] = useSavedValue(initial, () => setResult(null));
  const [testing, startTest] = useTransition();
  const save = useSave();
  const kind = kindOf(v.provider);
  const dirty = v.provider !== initial.provider || v.model !== initial.model || v.effort !== initial.effort;
  const list = models[v.provider];
  const apiModels = Array.isArray(list) ? list : [];
  const modelInfo = apiModels.find((m) => m.id === v.model);
  const efforts = effortChoices(kind, v.model, modelInfo);
  const note = kind === "claude" ? claudeModel(v.model)?.note : kind === "codex" ? CODEX_MODELS.find((m) => m.id === v.model)?.note ?? "Not tested with real Codex yet. Its effort can't be set here." : kind === "antigravity" ? "Not tested with real Antigravity yet. Its models come from your Google account." : undefined;
  const noteId = `${initial.task}-note`;

  // An added API's models come from its own list, and Antigravity's from your account: fetched once per AI when the row needs it.
  useEffect(() => {
    if ((kind !== "api" && kind !== "antigravity") || models[v.provider]) return;
    let live = true;
    void modelsOf(v.provider).then((r) => live && setModels((m) => ({ ...m, [v.provider]: "models" in r ? r.models : "failed" })));
    return () => {
      live = false;
    };
  }, [kind, v.provider, models]);

  /** A new model keeps the effort only if it takes it: Sonnet 4.6 has no Extra high (it runs as High). */
  const pickModel = (model: string) => {
    const next = effortChoices(kind, model, apiModels.find((m) => m.id === model));
    const effort = v.effort && !next.levels.includes(v.effort) ? (kind === "claude" ? "high" : null) : v.effort;
    setV({ ...v, model, effort });
  };
  const choose = (provider: string) => {
    setResult(null);
    const added = providers.find((p) => p.id === provider);
    if (provider === "claude" || (added && isClaudeApi(added) && provider !== initial.provider)) return setV({ ...v, provider, model: DEFAULT_CLAUDE_MODEL, effort: "low" });
    setV({ ...v, provider, model: provider === initial.provider ? initial.model : "", effort: provider === initial.provider ? initial.effort : null });
  };
  const options = [
    { value: "claude", label: "Claude Code" },
    ...(info.web ? [] : [{ value: "codex", label: "Codex" }, { value: "antigravity", label: "Antigravity" }]),
    ...providers.filter((p) => !info.web || isClaudeApi(p)).map((p) => ({ value: p.id, label: p.name })),
  ];
  const effortItems = [...efforts.levels.map((e) => ({ value: e, label: EFFORT_LABELS[e] })), { value: "default", label: efforts.fallback }];

  return (
    <li className={cn("grid gap-3 rounded-xl border p-3.5 transition-colors duration-200 lg:grid-cols-[minmax(0,1fr)_150px_minmax(0,1.2fr)_170px_auto] lg:items-end", dirty ? "border-(--brand-1)/30 bg-(--glow)" : "border-border bg-muted/30")}>
      <div className="min-w-0 self-center">
        <p className="flex items-center gap-1.5 font-medium">
          {info.title}
          {info.web && <Search className="size-3.5 text-muted-foreground" aria-label="Searches the web" />}
        </p>
        <p className="text-sm text-muted-foreground">{info.what}</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${initial.task}-ai`} className="text-xs text-muted-foreground">
          AI
        </Label>
        <Select items={options} value={v.provider} onValueChange={(x) => x && choose(String(x))} disabled={options.length === 1}>
          <SelectTrigger id={`${initial.task}-ai`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${initial.task}-model`} className="text-xs text-muted-foreground">
          Model
        </Label>
        {kind === "claude" ? (
          <Select items={CLAUDE_ITEMS} value={v.model} onValueChange={(x) => x && pickModel(String(x))}>
            <SelectTrigger id={`${initial.task}-model`} className="w-full" aria-describedby={note ? noteId : undefined}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CLAUDE_MODELS.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <ModelPicker
            id={`${initial.task}-model`}
            items={kind === "codex" ? CODEX_ITEMS : apiModels.map(apiItem)}
            value={v.model}
            onChange={pickModel}
            placeholder={kind === "codex" ? "Codex's default" : kind === "antigravity" ? "Antigravity's default" : list === undefined ? "Loading its models…" : "Search or type a model"}
            invalid={kind === "api" && !v.model}
            describedBy={note ? noteId : undefined}
          />
        )}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-1.5">
        <Label htmlFor={`${initial.task}-effort`} className="text-xs text-muted-foreground">
          Effort
        </Label>
        {efforts.levels.length ? (
          <Select items={effortItems} value={v.effort ?? "default"} onValueChange={(x) => x && setV({ ...v, effort: x === "default" ? null : (x as Effort) })}>
            <SelectTrigger id={`${initial.task}-effort`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {effortItems.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p id={`${initial.task}-effort`} className="flex h-8 items-center text-sm text-muted-foreground">
            {kind === "codex" ? "Codex's own" : kind === "antigravity" ? "Part of the model" : "The model's own"}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {dirty && (
          <Button size="sm" disabled={save.pending || (kind === "api" && !v.model)} onClick={() => save.run(() => saveTaskAi(v))} className="bg-brand text-primary-foreground hover:bg-brand hover:brightness-110">
            {save.pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save aria-hidden="true" />}
            Save
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={testing || (kind === "api" && !v.model)}
          onClick={() =>
            startTest(async () => {
              setResult(null);
              const r = await testAi({ provider: v.provider, model: v.model });
              setResult({ tone: r.ok ? "green" : "red", text: r.message });
            })
          }
        >
          {testing ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Zap aria-hidden="true" />}
          Test
        </Button>
      </div>
      {(note || list === "failed") && (
        <p id={noteId} className="text-xs text-muted-foreground lg:col-span-5">
          {list === "failed" && kind === "api" ? "Couldn't load its models: type one, or Check the AI above. " : ""}
          {list === "failed" && kind === "antigravity" ? "Couldn't load its models: type one, or leave it empty for its default. " : ""}
          {note}
        </p>
      )}
      <p role="status" className="empty:hidden lg:col-span-5">
        {result && <Status tone={result.tone}>{result.text}</Status>}
        {save.error && <Status tone="red">{save.error}</Status>}
        {save.saved && !dirty && <Status tone="green">Saved</Status>}
      </p>
    </li>
  );
}

/** Which AI, model and effort answer each kind of request. Each row saves on its own; Test asks one tiny question. */
export function TaskAis({ tasks, providers }: { tasks: TaskView[]; providers: ProviderView[] }) {
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Test asks the AI one tiny question with the row&apos;s model, before or after you save. Answers are checked against the shape the app needs; an AI other than Claude Code that gets it wrong is asked once more, except for web searches.</p>
      <ul className="grid gap-2">
        {tasks.map((t) => (
          <TaskRow key={t.task} initial={t} providers={providers} />
        ))}
      </ul>
    </div>
  );
}

/** The daily cap, and the automatic drafts' threshold and number. */
export function SpendingForm({ initial }: { initial: { dailyCapUsd: number; draftMinScore: number; draftsPerDay: number } }) {
  const [v, setV] = useState(initial);
  const save = useSave();
  const field = (key: keyof typeof v, label: string, hint: string, props: { min: number; max: number; step?: number }) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`spend-${key}`}>{label}</Label>
      <Input id={`spend-${key}`} type="number" {...props} value={v[key]} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.run(() => saveSpending(v));
      }}
    >
      <div className="grid gap-5 sm:grid-cols-3">
        {field("dailyCapUsd", "Daily cap", "Dollars, for the AIs with a known price (Claude, OpenAI by key, OpenRouter). Past it, work waits for midnight. 0 means no cap.", { min: 0, max: 50, step: 0.5 })}
        {field("draftMinScore", "Automatic drafts from score", "While automatic drafts are on (Automatic tab), jobs at this fit score or more are drafted after a fit check.", { min: 0, max: 100 })}
        {field("draftsPerDay", "Automatic drafts a day", "Drafts you ask for don't count.", { min: 0, max: 50 })}
      </div>
      <SaveRow {...save} />
    </form>
  );
}
