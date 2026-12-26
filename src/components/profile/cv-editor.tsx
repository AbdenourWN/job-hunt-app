"use client";

import { useContext, useState, useTransition, type ReactNode } from "react";
import { saveCv, saveDetailed } from "@/app/profile-actions";
import { describePath, fromForm, issuesForForm, type CvForm } from "@/profile/cv-form";
import type { FieldIssue } from "@/profile/save";
import { CvFields, CvScope, type CvSection } from "./cv-parts";
import { ErrorSummary, SaveBar } from "./editor-bits";

/** Each part's title, and what it is for: a detailed resume's own words where they differ. */
const PARTS: { id: CvSection; title: string; about?: string; detailedAbout?: string }[] = [
  { id: "header", title: "Header", about: "The top of your CV." },
  { id: "contact", title: "Contact" },
  { id: "summaries", title: "Summaries", about: "Versions of your summary for different kinds of job. The AI picks one per job and never rewrites it.", detailedAbout: "Used as it is when the AI's summary for a job doesn't hold. The first one counts." },
  { id: "skills", title: "Skills", about: "Groups keep your order; the AI only reorders the skills inside each one for a job.", detailedAbout: "All of them, even the basics you'd leave off a CV: the AI shows only the ones a job asks for, spelled as you do here." },
  { id: "experience", title: "Experience", about: "Jobs and internships, newest first." },
  { id: "projects", title: "Projects" },
  { id: "education", title: "Education" },
  { id: "languages", title: "Languages and soft skills" },
];

/** One part of the CV, with its anchor for the quick links. */
function Part({ part, title, description, children }: { part: string; title: string; description?: string; children: ReactNode }) {
  const anchor = `${useContext(CvScope)}-part-${part}`;
  return (
    <section id={anchor} aria-labelledby={`${anchor}-title`} className="grid scroll-mt-24 gap-3 rounded-xl border bg-card p-4">
      <div>
        <h3 id={`${anchor}-title`} className="font-semibold">
          {title}
        </h3>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

interface EditorProps {
  initial: CvForm;
  /** What the file holds when `initial` isn't saved yet (a copy of your CV). Null: no file yet. */
  saved?: CvForm | null;
  /** Your detailed resume, which tailored CVs are written from. */
  detailed?: boolean;
}

/**
 * Every part of your CV. The AI only chooses from it (a summary, which lines, the skill order); the CV PDF is built
 * from your exact words. Saving checks the whole CV and points at anything that needs fixing. Your detailed resume is
 * edited the same way, without the header and contact details, which come from your CV.
 */
export function CvEditor(props: EditorProps) {
  return (
    <CvScope value={props.detailed ? "detailed" : "cv"}>
      <Editor {...props} />
    </CvScope>
  );
}

function Editor({ initial, saved: inFile, detailed = false }: EditorProps) {
  const scope = useContext(CvScope);
  const [saved, setSaved] = useState<CvForm | null>(inFile === undefined ? initial : inFile);
  const [cv, setCv] = useState(initial);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(cv) !== JSON.stringify(saved);

  const change = (patch: Partial<CvForm>) => {
    setCv((c) => ({ ...c, ...patch }));
    setJustSaved(false);
  };
  const save = () =>
    start(async () => {
      const result = await (detailed ? saveDetailed : saveCv)(fromForm(cv));
      if (!result.ok) return setIssues(issuesForForm(result.issues, cv));
      setIssues([]);
      setSaved(cv);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3000);
    });

  const parts = PARTS.filter((p) => !detailed || (p.id !== "header" && p.id !== "contact"));

  return (
    <div className="grid gap-4">
      <ErrorSummary issues={issues} scope={scope} describe={describePath} />
      <nav aria-label={detailed ? "Parts of your detailed resume" : "Parts of your CV"} className="flex flex-wrap gap-1.5">
        {parts.map((p) => (
          <a key={p.id} href={`#${scope}-part-${p.id}`} className="rounded-full border px-3 py-1 text-sm text-muted-foreground transition-colors hover:border-(--brand-1)/30 hover:bg-(--glow) hover:text-foreground">
            {p.title}
          </a>
        ))}
      </nav>

      {parts.map((p) => (
        <Part key={p.id} part={p.id} title={p.title} description={(detailed && p.detailedAbout) || p.about}>
          <CvFields section={p.id} cv={cv} issues={issues} detailed={detailed} onChange={change} />
        </Part>
      ))}

      <SaveBar dirty={dirty} pending={pending} saved={justSaved} what={detailed ? "detailed resume" : "CV"} onSave={save} onReset={() => (setCv(saved ?? initial), setIssues([]))} />
    </div>
  );
}
