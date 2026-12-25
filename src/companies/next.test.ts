import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { jobsByCompany, listCompanies, nextUp } from "@/db/companies";
import { companies, contacts, contactSearches, jobs } from "@/db/schema";
import { setSetting } from "@/db/settings";

let db: AppDb;
const NOW = new Date("2026-12-20T12:00:00Z");
const fit = (score: number) => ({ score, stack: score, level: score, direction: score, reasons: [], gaps: [], model: "m", at: "2026-12-01T00:00:00Z" });
const researched = "2026-12-01T00:00:00Z";

function company(name: string, extra: Partial<typeof companies.$inferInsert> = {}) {
  return db.insert(companies).values({ country: "es", name, key: name.toLowerCase(), source: "ai", ...extra }).returning({ id: companies.id }).get().id;
}

/** A search at a company, and the people it found. */
function people(companyId: number, ...found: { name: string; valid?: boolean; written?: boolean }[]) {
  const searchId = db.insert(contactSearches).values({ companyId }).returning({ id: contactSearches.id }).get().id;
  for (const p of found) {
    db.insert(contacts)
      .values({
        companyId, searchId, name: p.name, role: "Recruiter", kind: "recruiter", sourceUrl: "https://acme.example/team", check: "page", emailStatus: p.valid ? "valid" : null,
        messages: p.written ? ({} as NonNullable<typeof contacts.$inferInsert.messages>) : null,
      })
      .run();
  }
}

const list = (opts: { visa?: boolean; most?: number } = {}) => nextUp(db, listCompanies(db), jobsByCompany(db), { visa: false, now: NOW, ...opts }).map((n) => [n.company.name, n.step, n.person]);

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
});

describe("write to these next", () => {
  it("gives each company its one next step", () => {
    company("Acme");
    const globex = company("Globex", { fit: fit(80), researchedAt: researched });
    const hooli = company("Hooli", { fit: fit(80), researchedAt: researched, stage: "people" });
    const initech = company("Initech", { fit: fit(80), researchedAt: researched, stage: "people" });
    const umbrella = company("Umbrella", { fit: fit(80), researchedAt: researched, stage: "people" });
    const soylent = company("Soylent", { fit: fit(80), researchedAt: researched });
    people(hooli, { name: "Dana Tester" });
    people(initech, { name: "Paula Sample" }, { name: "Kai Example", written: true });
    people(umbrella, { name: "Paula Sample", written: true }, { name: "Robin Doe", written: true, valid: true });
    people(soylent);
    expect(globex).toBeGreaterThan(0);
    const steps = Object.fromEntries(list({ most: 9 }).map(([name, step, person]) => [name, [step, person]]));
    expect(steps).toEqual({
      Acme: ["research", null],
      Globex: ["people", null],
      Hooli: ["message", "Dana Tester"],
      Initech: ["email", "Kai Example"],
      Umbrella: ["send", "Robin Doe"],
      Soylent: ["linkedin", null],
    });
  });

  it("puts replies first, then follow-ups that are due, then the best fit", () => {
    company("Good", { fit: fit(75), researchedAt: researched });
    company("Better", { fit: fit(85), researchedAt: researched });
    company("Waiting", { fit: fit(99), researchedAt: researched, stage: "contacted", updatedAt: "2026-12-18T12:00:00Z" });
    company("Due", { fit: fit(70), researchedAt: researched, stage: "contacted", updatedAt: "2026-12-10T12:00:00Z" });
    company("Answered", { fit: fit(40), researchedAt: researched, stage: "replied" });
    expect(list().map(([name, step]) => `${name}: ${step}`)).toEqual(["Answered: reply", "Due: follow-up", "Better: people", "Good: people"]);
  });

  it("leaves out what isn't worth your time", () => {
    company("Aside", { fit: fit(90), researchedAt: researched, stage: "no" });
    company("Later", { fit: fit(90), researchedAt: researched, stage: "later" });
    company("Bakery", { fit: fit(90), researchedAt: researched, devTeam: "no" });
    company("Poor fit", { fit: fit(45), researchedAt: researched });
    company("Quiet", { siteReadAt: researched });
    expect(list()).toEqual([]);
  });

  it("counts your jobs' scores, sponsors when you need one, and the sizes you picked", () => {
    company("Known", { country: "nl", source: "jobs" });
    db.insert(jobs).values({ key: "k", source: "web", sourceId: "k", url: "https://jobs.example.com/1", title: "Analyst", company: "Known", countries: ["nl"], fit: { score: 88, skills: 80, level: 80, direction: 80, reasons: [], gaps: [], dealBreaker: null, model: "m", at: researched } }).run();
    company("Unknown");
    company("Sponsor", { country: "nl", fit: fit(75), researchedAt: researched, sponsor: "register" });
    expect(list().map((l) => l[0])).toEqual(["Known", "Sponsor", "Unknown"]);
    expect(list({ visa: true }).map((l) => l[0])).toEqual(["Sponsor", "Known", "Unknown"]);

    company("Huge", { fit: fit(85), researchedAt: researched, size: "large" });
    expect(list()[0][0]).toBe("Huge");
    setSetting(db, "companyPrefs", { sizes: ["startup"], likes: "", avoid: "" });
    expect(list()[0][0]).toBe("Known");
  });
});
