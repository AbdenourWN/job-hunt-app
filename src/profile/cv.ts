/**
 * The shape of private/cv.json: your CV as data. Claude only chooses from it (a summary, which lines,
 * the skills order); the code builds the CV from your exact words. **Bold** marks words to set in bold.
 */
import { z } from "zod";

const Text = z.string().trim().min(1, "must not be empty");
const Id = z.string().regex(/^[a-z0-9-]+$/, "use lowercase letters, digits and dashes");
const Link = z.strictObject({ label: Text, url: z.url("must be a full address, starting with https://") });

/** A job's or project's lines, and how many of them the CV shows (so it stays on one page). */
const Lines = { show: z.number().int().min(1), lines: z.array(Text).min(1, "needs at least one line") };
const showsWhatItHas = (e: { show: number; lines: string[] }) => e.show <= e.lines.length;
const showsTooMany = { message: "shows more lines than it has", path: ["show"] };

const Job = z.strictObject({ id: Id, role: Text, company: Text, place: Text.nullable(), dates: Text, ...Lines }).refine(showsWhatItHas, showsTooMany);
const Project = z.strictObject({ id: Id, name: Text, links: z.array(Link), ...Lines }).refine(showsWhatItHas, showsTooMany);

export const Cv = z
  .strictObject({
    name: Text,
    /** The name your contact messages are signed with, first name first ("Ada Lovelace"); `name` when left out. */
    signAs: Text.optional(),
    headline: Text,
    contact: z.strictObject({ location: Text, phone: Text, email: Text.pipe(z.email("must be a full email address")), links: z.array(Link) }),
    /** Pre-written versions of the summary, by name ("backend", "ai"…). Claude picks one per job. */
    summaries: z.record(Id, Text).refine((s) => Object.keys(s).length > 0, "needs at least one summary"),
    /** The groups keep your order; Claude only reorders the skills inside each one, never adding or renaming one. */
    skills: z.array(z.strictObject({ label: Text, items: z.array(Text).min(1, "needs at least one skill") })).min(1, "needs at least one group of skills"),
    experience: z.array(Job),
    projects: z.array(Project),
    education: z.array(z.strictObject({ degree: Text, school: Text, dates: z.string() })),
    languages: z.array(Text),
    softSkills: z.array(Text),
  })
  .superRefine((cv, ctx) => {
    const ids = [...cv.experience, ...cv.projects].map((e) => e.id);
    for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) {
      ctx.addIssue({ code: "custom", message: `the id "${id}" is used twice`, path: ["experience"] });
    }
  });

export type Cv = z.infer<typeof Cv>;
