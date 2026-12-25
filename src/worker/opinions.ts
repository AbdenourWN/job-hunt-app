/**
 * The "opinions" run: "What people say" about working at each company, one web search request per company
 * (src/companies/opinions.ts). It follows research by itself for the companies that have or likely have
 * developers, and runs from a company page. Each answer is saved as it comes, so a run cut short carries on.
 */
import { z } from "zod";
import { askAI } from "@/ai/ask";
import { candidateOf } from "@/candidate/candidate";
import type { ClaudeRunner } from "@/claude/cli";
import { checkOpinions, OpinionsAnswer, opinionsPrompt, opinionsSystem } from "@/companies/opinions";
import { getCompany, saveOpinions, type Company } from "@/db/companies";
import { notify } from "@/db/notifications";
import { getSetting } from "@/db/settings";
import { plural } from "@/lib/format";
import { countryInText } from "@/lib/places";
import type { Handler } from "./loop";

export const OpinionsParams = z.object({ companyIds: z.array(z.number().int().positive()).min(1).max(500), auto: z.boolean().optional() });

export function opinionsHandler(runner?: ClaudeRunner): Handler {
  return async ({ db, run, progress, stopWanted }) => {
    const { companyIds } = OpinionsParams.parse(run.params);
    const todo = companyIds.map((id) => getCompany(db, id)).filter((c): c is Company => !!c && !(c.opinions && c.opinions.at >= run.queuedAt));
    if (!todo.length) return "Nothing to look up";
    const model = getSetting(db, "opinionsModel");
    let done = 0;
    let points = 0;
    for (const c of todo) {
      if (stopWanted()) break;
      progress(done, todo.length, `Searching what people say about ${c.name}`);
      const answer = await askAI(
        db,
        {
          task: "opinions", purpose: "company-opinions",
          system: opinionsSystem(candidateOf(db)),
          prompt: opinionsPrompt({ name: c.name, country: countryInText(c.country), website: c.website, summary: c.summary }),
          schema: OpinionsAnswer,
          model,
          effort: getSetting(db, "opinionsEffort") ?? undefined,
          webSearch: true,
          runId: run.id,
        },
        runner,
      );
      const opinions = checkOpinions(answer, c.website, model);
      saveOpinions(db, c.id, opinions);
      points += opinions.points.length;
      done++;
    }
    progress(done, todo.length, "Done");
    if (done === 1) notify(db, { kind: "companies", title: `What people say about ${todo[0].name}`, body: plural(points, "point"), href: `/companies/${todo[0].id}#opinions` });
    else if (done > 1) notify(db, { kind: "companies", title: `What people say: ${plural(done, "company", "companies")}`, body: `${plural(points, "point")} found`, href: "/companies" });
    return `${plural(done, "company", "companies")}: ${plural(points, "point")} found`;
  };
}
