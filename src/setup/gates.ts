/**
 * Closing what lacks its setup. The buttons, the actions behind them and the worker's runs all ask here, so a feature
 * is open or closed everywhere at once: a page left open, or an automatic task, can't start what can't work.
 */
import type { AppDb } from "@/db/client";
import { Closed } from "@/lib/closed";
import type { Handler } from "@/worker/loop";
import { checkSetup, FEATURE_NEEDS, gateFor, type Feature, type Gate } from "./checks";
import { SHORT } from "./guide";
import type { SetupStep } from "./state";

/** A closed feature as its button shows it: the step to finish, its short name, and what its check found. */
export interface ClosedFeature {
  step: SetupStep;
  needs: string;
  why: string;
}
export type ClosedFeatures = Partial<Record<Feature, ClosedFeature>>;

const closedFrom = (gate: Gate): ClosedFeature => ({
  step: gate.needs[0].step,
  needs: [...new Set(gate.needs.map((n) => SHORT[n.step]))].join(", "),
  why: gate.needs.map((n) => n.detail).join(" "),
});

/** Every feature that is closed now, with what it needs. */
export async function closedFeatures(db: AppDb): Promise<ClosedFeatures> {
  const checks = await checkSetup(db);
  const gates = (Object.keys(FEATURE_NEEDS) as Feature[]).map((f) => [f, gateFor(f, checks, db)] as const);
  return Object.fromEntries(gates.filter(([, g]) => !g.open).map(([f, g]) => [f, closedFrom(g)]));
}

/** What this feature still needs, or null when it is open. */
export async function closedNow(db: AppDb, feature: Feature): Promise<ClosedFeature | null> {
  const gate = gateFor(feature, await checkSetup(db), db);
  return gate.open ? null : closedFrom(gate);
}

/** The feature each kind of run belongs to. The free checks, the freshness check and the sponsor registers need no setup. */
export const RUN_FEATURE: Record<string, Feature> = {
  collect: "collect", fit: "fit", add: "fit", draft: "draft", fix: "draft", revise: "draft", fill: "fill", mail: "mailCheck",
  contact: "contacts", "email-find": "findEmail", "email-read": "findEmail", message: "messages", "company-message": "messages",
  companies: "companies", research: "companies", opinions: "companies", people: "companies", resume: "resume",
};

/** The worker's handlers, each looking at its feature's setup before it starts. */
export function withGates(handlers: Record<string, Handler>): Record<string, Handler> {
  return Object.fromEntries(
    Object.entries(handlers).map(([kind, handler]) => {
      const feature = RUN_FEATURE[kind];
      const gated: Handler = async (ctx) => {
        const closed = await closedNow(ctx.db, feature);
        if (closed) throw new Closed(closed.why, closed.step);
        return handler(ctx);
      };
      return [kind, feature ? gated : handler];
    }),
  );
}
