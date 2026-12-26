"use client";

import { CalendarClock, Plus } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CvForm, LinkForm } from "@/profile/cv-form";
import { dateAdvice } from "@/profile/dates";
import type { FieldIssue } from "@/profile/save";
import { ChipsInput, Field, fieldId, invalidProps, issueAt, ItemControls, moved } from "./editor-bits";

export const CV_SECTIONS = ["header", "contact", "summaries", "skills", "experience", "projects", "education", "languages"] as const;
export type CvSection = (typeof CV_SECTIONS)[number];

/** Your CV and your detailed resume are both on the page, each in its tab: their fields need ids of their own. */
export const CvScope = createContext("cv");
export const useIds = () => {
  const scope = useContext(CvScope);
  return (path: string) => fieldId(scope, path);
};

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} className="w-fit border-dashed">
      <Plus aria-hidden="true" />
      {children}
    </Button>
  );
}

/** An entry of a list (a job, a project…) in its own box, with its controls. */
function Entry({ title, controls, children }: { title: string; controls: ReactNode; children: ReactNode }) {
  return (
    <li className="animate-rise grid gap-3 rounded-lg border bg-muted/30 p-3 transition-colors duration-200 focus-within:border-(--brand-1)/30 focus-within:bg-(--glow)">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm font-medium">{title}</p>
        {controls}
      </div>
      {children}
    </li>
  );
}

function LinksEditor({ base, links, issues, onChange }: { base: string; links: LinkForm[]; issues: FieldIssue[]; onChange: (l: LinkForm[]) => void }) {
  const id = useIds();
  return (
    <div className="grid gap-2">
      {links.map((l, i) => {
        const p = `${base}.${i}`;
        const labelErr = issueAt(issues, `${p}.label`);
        const urlErr = issueAt(issues, `${p}.url`);
        return (
          <div key={i} className="grid items-start gap-2 sm:grid-cols-[160px_1fr_auto]">
            <Field id={id(`${p}.label`)} label={`Link ${i + 1} label`} error={labelErr}>
              <Input id={id(`${p}.label`)} value={l.label} placeholder="GitHub" onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} {...invalidProps(id(`${p}.label`), labelErr)} />
            </Field>
            <Field id={id(`${p}.url`)} label="Address" error={urlErr}>
              <Input id={id(`${p}.url`)} type="url" value={l.url} placeholder="https://github.com/you" onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} {...invalidProps(id(`${p}.url`), urlErr)} />
            </Field>
            <div className="sm:pt-5">
              <ItemControls index={i} count={links.length} label={`link ${l.label || i + 1}`} onMove={(to) => onChange(moved(links, i, to))} onRemove={() => onChange(links.filter((_, j) => j !== i))} />
            </div>
          </div>
        );
      })}
      <AddButton onClick={() => onChange([...links, { label: "", url: "" }])}>Add a link</AddButton>
    </div>
  );
}

/** A job's or project's lines, and how many of them the CV shows so it stays on one page. `all`: a detailed resume, where every line counts. */
function LinesEditor({ base, lines, show, all, issues, onChange }: { base: string; lines: string[]; show: number; all: boolean; issues: FieldIssue[]; onChange: (v: { lines: string[]; show: number }) => void }) {
  const id = useIds();
  const showErr = issueAt(issues, `${base}.show`);
  const linesErr = issueAt(issues, `${base}.lines`);
  const set = (next: string[], nextShow = show) => onChange({ lines: next, show: Math.max(1, Math.min(nextShow, Math.max(1, next.length))) });
  return (
    <div className="grid gap-2">
      <p className="text-xs font-medium text-muted-foreground">{all ? "Everything you did there, one fact a line: tools, numbers, results. The more there is, the more the AI has to pick from." : "Lines, best first. Wrap words in **double stars** to set them in bold."}</p>
      <ol className="grid gap-1.5">
        {lines.map((line, i) => {
          const p = `${base}.lines.${i}`;
          const err = issueAt(issues, p);
          return (
            <li key={i} className="grid gap-1">
              <div className="flex items-start gap-1.5">
                <span className="w-5 pt-2 text-right text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                  {i + 1}
                </span>
                <Textarea id={id(p)} aria-label={`Line ${i + 1}`} value={line} rows={1} onChange={(e) => set(lines.map((x, j) => (j === i ? e.target.value : x)))} className={!all && i >= show ? "field-sizing-content min-h-9 opacity-60" : "field-sizing-content min-h-9"} {...invalidProps(id(p), err)} />
                <ItemControls index={i} count={lines.length} label={`line ${i + 1}`} onMove={(to) => set(moved(lines, i, to))} onRemove={() => set(lines.filter((_, j) => j !== i))} />
              </div>
              {err && (
                <p id={`${id(p)}-error`} className="pl-7 text-xs text-red-600 dark:text-red-400">
                  {err}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {linesErr && <p className="text-xs text-red-600 dark:text-red-400">{linesErr}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <AddButton onClick={() => set([...lines, ""])}>Add a line</AddButton>
        {!all && <Field id={id(`${base}.show`)} label="Lines on the CV" error={showErr} hint={lines.length ? `The AI picks up to this many of the ${lines.length}; faded ones are spares.` : undefined}>
          <Input id={id(`${base}.show`)} type="number" min={1} max={Math.max(1, lines.length)} value={show} onChange={(e) => set(lines, Number(e.target.value) || 1)} className="w-24" {...invalidProps(id(`${base}.show`), showErr)} />
        </Field>}
      </div>
    </div>
  );
}

/** What to change in the jobs' dates so a tracking system counts them right. Nothing when they're fine. */
function DateAdvice({ jobs }: { jobs: CvForm["experience"] }) {
  const advice = dateAdvice(jobs);
  if (!advice.length) return null;
  return (
    <div role="status" className="grid gap-1.5 rounded-lg bg-(--tone-orange-bg) p-3 text-sm text-(--tone-orange-fg)">
      <p className="flex items-center gap-2 font-medium">
        <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
        Dates a tracking system could misread
      </p>
      <ul className="grid list-disc gap-1 pl-6">
        {advice.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </div>
  );
}

/** The fields of one part of a CV: the editor shows every part, a resume's review the one you open. */
export function CvFields({ section, cv, issues, detailed = false, onChange: change }: { section: CvSection; cv: CvForm; issues: FieldIssue[]; detailed?: boolean; onChange: (patch: Partial<CvForm>) => void }) {
  const id = useIds();
  const err = (path: string) => issueAt(issues, path);
  const text = (path: string, label: string, value: string, onChange: (v: string) => void, opts: { type?: string; placeholder?: string; hint?: string; optional?: boolean; className?: string } = {}) => (
    <Field id={id(path)} label={label} error={err(path)} hint={opts.hint} optional={opts.optional} className={opts.className}>
      <Input id={id(path)} type={opts.type ?? "text"} value={value} placeholder={opts.placeholder} onChange={(e) => onChange(e.target.value)} {...invalidProps(id(path), err(path))} />
    </Field>
  );
  const listErr = (path: string) => (err(path) ? <p className="text-xs text-red-600 dark:text-red-400">{err(path)}</p> : null);

  switch (section) {
    case "header":
      return (
        <>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("name", "Name", cv.name, (v) => change({ name: v }), { placeholder: "Test Person" })}
          {text("headline", "Headline", cv.headline, (v) => change({ headline: v }), { placeholder: "Software Engineer" })}
          {text("signAs", "Sign messages as", cv.signAs, (v) => change({ signAs: v }), { optional: true, hint: "First name first. Your name is used when empty." })}
        </div>
        </>
      );
    case "contact":
      return (
        <>
        <div className="grid gap-3 sm:grid-cols-3">
          {text("contact.location", "Location", cv.contact.location, (v) => change({ contact: { ...cv.contact, location: v } }), { placeholder: "City, Country" })}
          {text("contact.phone", "Phone", cv.contact.phone, (v) => change({ contact: { ...cv.contact, phone: v } }), { type: "tel" })}
          {text("contact.email", "Email", cv.contact.email, (v) => change({ contact: { ...cv.contact, email: v } }), { type: "email" })}
        </div>
        <LinksEditor base="contact.links" links={cv.contact.links} issues={issues} onChange={(links) => change({ contact: { ...cv.contact, links } })} />
        </>
      );
    case "summaries":
      return (
        <>
        {listErr("summaries")}
        <ul className="grid gap-2">
          {cv.summaries.map((s, i) => (
            <Entry key={i} title={s.id || `Summary ${i + 1}`} controls={<ItemControls index={i} count={cv.summaries.length} label={`summary ${s.id || i + 1}`} onMove={(to) => change({ summaries: moved(cv.summaries, i, to) })} onRemove={() => change({ summaries: cv.summaries.filter((_, j) => j !== i) })} />}>
              {text(`summaries.${i}.id`, "Name", s.id, (v) => change({ summaries: cv.summaries.map((x, j) => (j === i ? { ...x, id: v } : x)) }), { placeholder: "backend", hint: "A short name for the kind of job it fits.", className: "max-w-xs" })}
              <Field id={id(`summaries.${i}.text`)} label="Text" error={err(`summaries.${i}.text`)}>
                <Textarea id={id(`summaries.${i}.text`)} value={s.text} rows={3} onChange={(e) => change({ summaries: cv.summaries.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} className="field-sizing-content min-h-20" {...invalidProps(id(`summaries.${i}.text`), err(`summaries.${i}.text`))} />
              </Field>
            </Entry>
          ))}
        </ul>
        <AddButton onClick={() => change({ summaries: [...cv.summaries, { id: "", text: "" }] })}>Add a summary</AddButton>
        </>
      );
    case "skills":
      return (
        <>
        {listErr("skills")}
        <ul className="grid gap-2">
          {cv.skills.map((g, i) => (
            <Entry key={i} title={g.label || `Group ${i + 1}`} controls={<ItemControls index={i} count={cv.skills.length} label={`skill group ${g.label || i + 1}`} onMove={(to) => change({ skills: moved(cv.skills, i, to) })} onRemove={() => change({ skills: cv.skills.filter((_, j) => j !== i) })} />}>
              <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
                {text(`skills.${i}.label`, "Group", g.label, (v) => change({ skills: cv.skills.map((x, j) => (j === i ? { ...x, label: v } : x)) }), { placeholder: "Languages" })}
                <Field id={id(`skills.${i}.items`)} label="Skills" error={err(`skills.${i}.items`)} hint="Press Enter or a comma after each one.">
                  <ChipsInput id={id(`skills.${i}.items`)} values={g.items} placeholder="Python, TypeScript…" invalid={!!err(`skills.${i}.items`)} onChange={(items) => change({ skills: cv.skills.map((x, j) => (j === i ? { ...x, items } : x)) })} />
                </Field>
              </div>
            </Entry>
          ))}
        </ul>
        <AddButton onClick={() => change({ skills: [...cv.skills, { label: "", items: [] }] })}>Add a skill group</AddButton>
        </>
      );
    case "experience":
      return (
        <>
        <ul className="grid gap-2">
          {cv.experience.map((e, i) => {
            const set = (patch: Partial<CvForm["experience"][number]>) => change({ experience: cv.experience.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <Entry key={e.id || `new-${i}`} title={[e.role, e.company].filter(Boolean).join(" at ") || `Job ${i + 1}`} controls={<ItemControls index={i} count={cv.experience.length} label={`job ${e.company || i + 1}`} onMove={(to) => change({ experience: moved(cv.experience, i, to) })} onRemove={() => change({ experience: cv.experience.filter((_, j) => j !== i) })} />}>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {text(`experience.${i}.role`, "Role", e.role, (v) => set({ role: v }), { placeholder: "Backend Intern" })}
                  {text(`experience.${i}.company`, "Company", e.company, (v) => set({ company: v }), { placeholder: "Acme" })}
                  {text(`experience.${i}.place`, "Place", e.place, (v) => set({ place: v }), { optional: true, placeholder: "City or Remote" })}
                  {text(`experience.${i}.dates`, "Dates", e.dates, (v) => set({ dates: v }), { placeholder: "Feb 2025 – Jun 2025" })}
                </div>
                <LinesEditor all={detailed} base={`experience.${i}`} lines={e.lines} show={e.show} issues={issues} onChange={(v) => set(v)} />
              </Entry>
            );
          })}
        </ul>
        {listErr("experience")}
        <DateAdvice jobs={cv.experience} />
        <AddButton onClick={() => change({ experience: [...cv.experience, { id: "", role: "", company: "", place: "", dates: "", show: 1, lines: [""] }] })}>Add a job</AddButton>
        </>
      );
    case "projects":
      return (
        <>
        <ul className="grid gap-2">
          {cv.projects.map((p, i) => {
            const set = (patch: Partial<CvForm["projects"][number]>) => change({ projects: cv.projects.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <Entry key={p.id || `new-${i}`} title={p.name || `Project ${i + 1}`} controls={<ItemControls index={i} count={cv.projects.length} label={`project ${p.name || i + 1}`} onMove={(to) => change({ projects: moved(cv.projects, i, to) })} onRemove={() => change({ projects: cv.projects.filter((_, j) => j !== i) })} />}>
                {text(`projects.${i}.name`, "Name", p.name, (v) => set({ name: v }), { className: "max-w-md" })}
                <LinksEditor base={`projects.${i}.links`} links={p.links} issues={issues} onChange={(links) => set({ links })} />
                <LinesEditor all={detailed} base={`projects.${i}`} lines={p.lines} show={p.show} issues={issues} onChange={(v) => set(v)} />
              </Entry>
            );
          })}
        </ul>
        <AddButton onClick={() => change({ projects: [...cv.projects, { id: "", name: "", links: [], show: 1, lines: [""] }] })}>Add a project</AddButton>
        </>
      );
    case "education":
      return (
        <>
        <ul className="grid gap-2">
          {cv.education.map((e, i) => {
            const set = (patch: Partial<CvForm["education"][number]>) => change({ education: cv.education.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <Entry key={i} title={e.degree || `Education ${i + 1}`} controls={<ItemControls index={i} count={cv.education.length} label={`education ${e.degree || i + 1}`} onMove={(to) => change({ education: moved(cv.education, i, to) })} onRemove={() => change({ education: cv.education.filter((_, j) => j !== i) })} />}>
                <div className="grid gap-3 sm:grid-cols-3">
                  {text(`education.${i}.degree`, "Degree", e.degree, (v) => set({ degree: v }), { placeholder: "BSc Computer Science" })}
                  {text(`education.${i}.school`, "School", e.school, (v) => set({ school: v }))}
                  {text(`education.${i}.dates`, "Dates", e.dates, (v) => set({ dates: v }), { optional: true, placeholder: "2021 – 2025" })}
                </div>
              </Entry>
            );
          })}
        </ul>
        <AddButton onClick={() => change({ education: [...cv.education, { degree: "", school: "", dates: "" }] })}>Add education</AddButton>
        </>
      );
    case "languages":
      return (
        <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={id("languages")} label="Languages" hint='With your level, for example "English (Fluent)".' error={err("languages")}>
            <ChipsInput id={id("languages")} values={cv.languages} placeholder="English (Fluent)" onChange={(languages) => change({ languages })} />
          </Field>
          <Field id={id("softSkills")} label="Soft skills" optional error={err("softSkills")}>
            <ChipsInput id={id("softSkills")} values={cv.softSkills} placeholder="Teamwork" onChange={(softSkills) => change({ softSkills })} />
          </Field>
        </div>
        </>
      );
  }
}
