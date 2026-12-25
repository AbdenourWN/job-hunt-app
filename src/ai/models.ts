/**
 * The models each AI offers and the effort levels they take. Claude's and Codex's lists come from their docs
 * (checked 2026-12-24); an added API's list comes live from its /models address (see listModels in openai.ts).
 */

/** The effort levels the app can ask for. Claude takes all five (Sonnet 4.6 has no xhigh); OpenRouter names them per model. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const EFFORT_LABELS: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

export interface KnownModel {
  id: string;
  label: string;
  /** One line on when to pick it. */
  note: string;
  /** The effort levels it takes, and the one it uses when none is set. Empty when the app can't set its effort. */
  efforts: readonly Effort[];
  defaultEffort: Effort | null;
}

const ALL = EFFORTS;

/**
 * Pinned by full name, so a new release never changes them under you. Claude Code's docs: Pro, Max and Ultra plans
 * dropped Sonnet 4.6 from the /model list on 2026-12-17, but its full name still works; Fable can bill to usage
 * credits instead of the plan's limits; whether Pro includes Opus isn't stated, so Test it.
 */
export const CLAUDE_MODELS: readonly KnownModel[] = [
  { id: "claude-fable-5-2", label: "Fable 5.2", note: "The strongest. Can bill to paid usage credits instead of your plan's limits.", efforts: ALL, defaultEffort: "medium" },
  { id: "claude-opus-5-6", label: "Opus 5.6", note: "Strong and slower. Uses your plan's limits fastest: press Test to see if your plan has it.", efforts: ALL, defaultEffort: "medium" },
  { id: "claude-opus-5-5", label: "Opus 5.5", note: "The previous Opus.", efforts: ALL, defaultEffort: "medium" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6", note: "The newest Sonnet: a good balance.", efforts: ALL, defaultEffort: "medium" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "The previous Sonnet.", efforts: ALL, defaultEffort: "medium" },
  { id: "claude-sonnet-4-6", label: "Sonnet 4.6", note: "The app's default, measured on your jobs. Off Claude Code's list since Dec 17, still works by name.", efforts: ["low", "medium", "high", "max"], defaultEffort: "high" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "The fastest, and uses the least of your plan.", efforts: ALL, defaultEffort: "medium" },
];

/** The default Claude model: measured on your jobs (fit and drafts) at low effort. */
export const DEFAULT_CLAUDE_MODEL = "claude-sonnet-4-6";

export function claudeModel(id: string): KnownModel | undefined {
  return CLAUDE_MODELS.find((m) => m.id === id);
}

/**
 * The models Codex's docs list for `codex exec -m` with a ChatGPT sign-in. Which ones you get depends on your plan.
 * Effort isn't set: its docs don't show how to pass it to `codex exec`, and it isn't tested with real Codex yet.
 */
export const CODEX_MODELS: readonly KnownModel[] = [
  { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", note: "For demanding work.", efforts: [], defaultEffort: null },
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", note: "Everyday work. The docs' pick on Plus and above.", efforts: [], defaultEffort: null },
  { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", note: "For demanding work.", efforts: [], defaultEffort: null },
  { id: "gpt-6-astra", label: "GPT-6 Astra", note: "For demanding work.", efforts: [], defaultEffort: null },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", note: "Everyday work.", efforts: [], defaultEffort: null },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", note: "Writing. Needs Codex 0.159.0 or later.", efforts: [], defaultEffort: null },
  { id: "gpt-6-luna", label: "GPT-6 Luna", note: "Focused, repeatable tasks. The docs' pick on Free and Go.", efforts: [], defaultEffort: null },
];

/** A model an added API offers, with what its list says about it. Prices are dollars per million tokens. */
export interface ModelInfo {
  id: string;
  name: string | null;
  free: boolean;
  inPerM: number | null;
  outPerM: number | null;
  context: number | null;
  /** The effort levels it takes (OpenRouter's supported_efforts); empty when it doesn't say. */
  efforts: Effort[];
  defaultEffort: Effort | null;
}

export const isEffort = (v: unknown): v is Effort => typeof v === "string" && (EFFORTS as readonly string[]).includes(v);
