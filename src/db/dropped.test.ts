import { beforeEach, describe, expect, it } from "vitest";
import type { FoundJob } from "@/sources/types";
import { applyMigrations, openDb, type AppDb } from "./client";
import { deleteDropped, droppedJobs } from "./dropped";
import { saveFill } from "./fills";
import { addByYou, dropByYou, markSent, saveFound } from "./jobs";
import { deletedJobs, drafts, fills, jobs } from "./schema";

let db: AppDb;

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

const found = (title: string, company = "Acme"): FoundJob => ({
  source: "freehire",
  sourceId: `${company}-${title}`,
  url: `https://jobs.example.com/${company}/${encodeURIComponent(title)}`,
  title,
  company,
  location: "Berlin",
  countries: ["de"],
  cities: ["Berlin"],
  workMode: null,
  seniority: null,
  postedAt: null,
  description: "We build APIs.",
  details: {},
});

/** A job a search found. */
function saved(title: string, company?: string) {
  saveFound(db, found(title, company), null);
  return db.select().from(jobs).orderBy(jobs.id).all().pop()!.id;
}

/** A job a search found and you dropped. */
function dropped(title: string, company?: string) {
  const id = saved(title, company);
  dropByYou(db, id, "Not interested");
  return id;
}

const left = () => db.select({ id: jobs.id }).from(jobs).orderBy(jobs.id).all().map((j) => j.id);

function addDraft(jobId: number, folder: string | null) {
  return db
    .insert(drafts)
    .values({ jobId, cv: { summary: "backend", lines: {}, skills: {} }, letter: { company: "Acme", role: "Engineer", greeting: "Dear Acme,", paragraphs: ["I build APIs."] }, answers: [], keywords: [], folder, flags: [], model: "test" })
    .returning({ id: drafts.id })
    .get().id;
}

describe("deleting dropped jobs", () => {
  it("deletes only the jobs asked for that are still dropped and were never sent", () => {
    const asked = dropped("Backend Engineer");
    const sent = dropped("Data Engineer");
    markSent(db, sent, true);
    const open = saved("Platform Engineer");
    const other = dropped("Security Engineer");

    expect(deleteDropped(db, [asked, sent, open])).toEqual({ deleted: 1, folders: [] });
    expect(left()).toEqual([sent, open, other]);
  });

  it("takes each job's drafts and fills with it, and hands back its draft folders", () => {
    const id = dropped("Backend Engineer");
    const draft = addDraft(id, "1-acme");
    addDraft(id, null);
    saveFill(db, { jobId: id, draftId: draft, url: "https://jobs.example.com/form", fields: [], note: null });

    expect(deleteDropped(db, [id])).toEqual({ deleted: 1, folders: ["1-acme"] });
    expect(db.select().from(drafts).all()).toEqual([]);
    expect(db.select().from(fills).all()).toEqual([]);
  });

  it("keeps a deleted posting out of later collects, under the same or a reworded title", () => {
    deleteDropped(db, [dropped("Junior Java Developer")]);

    expect(saveFound(db, found("Junior Java Developer"), null)).toBe(false);
    expect(saveFound(db, found("Junior Java Developer - Flexible Hours, Growth"), null)).toBe(false);
    expect(left()).toEqual([]);
  });

  it("doesn't keep out a different job, or the same title at another company", () => {
    deleteDropped(db, [dropped("Junior Java Developer")]);

    expect(saveFound(db, found("Junior Python Developer"), null)).toBe(true);
    expect(saveFound(db, found("Junior Java Developer", "Globex"), null)).toBe(true);
  });

  it("still lets you add a deleted posting by its link, and then knows it again", () => {
    deleteDropped(db, [dropped("Junior Java Developer")]);

    expect(addByYou(db, found("Junior Java Developer"), null).isNew).toBe(true);
    expect(saveFound(db, found("Junior Java Developer"), null)).toBe(false);
    expect(left()).toHaveLength(1);
  });

  it("does nothing for an empty list or a job already gone, and remembers a posting once", () => {
    const id = dropped("Backend Engineer");
    expect(deleteDropped(db, [])).toEqual({ deleted: 0, folders: [] });
    deleteDropped(db, [id]);
    expect(deleteDropped(db, [id])).toEqual({ deleted: 0, folders: [] });

    addByYou(db, found("Backend Engineer"), null);
    const again = left()[0];
    dropByYou(db, again, "Not interested");
    expect(deleteDropped(db, [again]).deleted).toBe(1);
    expect(db.select().from(deletedJobs).all()).toHaveLength(1);
  });

  it("handles more jobs than one statement can carry", () => {
    for (let i = 0; i < 1200; i += 100) {
      db.insert(jobs)
        .values(Array.from({ length: 100 }, (_, j) => ({ key: `company${i + j}|engineer|de`, source: "freehire" as const, sourceId: String(i + j), url: `https://jobs.example.com/${i + j}`, title: "Engineer", company: `Company${i + j}`, stage: "dropped" as const })))
        .run();
    }
    expect(deleteDropped(db, left()).deleted).toBe(1200);
    expect(db.select().from(deletedJobs).all()).toHaveLength(1200);
  });

  it("lists every dropped job for the page, whatever the filters show", () => {
    const a = dropped("Backend Engineer");
    const b = dropped("Data Engineer");
    const { rows, ids } = droppedJobs(db, { q: "backend" });
    expect(rows.map((r) => r.id)).toEqual([a]);
    expect(ids).toEqual([b, a]);
  });
});
