import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeRunner } from "@/claude/cli";
import type { FindAnswer } from "@/companies/find-prompt";
import { addCompanyStep, removeCompanyStep, spread, stepsOf } from "@/db/companies";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { queueRun } from "@/db/runs";
import { claudeCalls, companies, jobs, notifications, registerSeen, runs } from "@/db/schema";
import { AUTO_TASKS, getSetting, setSetting } from "@/db/settings";
import type { ListPlace, LocationList } from "@/sources/locations";
import { companiesHandler, registerHandler } from "./companies";
import { tick } from "./loop";

let db: AppDb;

const IND_PAGE = `<p>The overview was last updated on 3 November 2026.</p><table><tbody>
<tr><th scope="row">Acme Software B.V.</th><td>12345678</td></tr>
<tr><th scope="row">Globex Cloud B.V.</th><td>23456789</td></tr>
<tr><th scope="row">Initech Data Labs B.V.</th><td>34567890</td></tr>
<tr><th scope="row">Umbrella Bakery B.V.</th><td>45678901</td></tr>
</tbody></table>`;

const fetcher = vi.fn(async () => new Response(IND_PAGE, { status: 200 }));

const lists = (...places: ListPlace[]): LocationList[] => [{ id: "a", name: "A", active: true, places, remote: false }];
const place = (code: string, focus = false): ListPlace => ({ kind: "country", code, focus });

/** A fake web: these home pages answer, and every other address is a 404. */
const web = (pages: Record<string, string>) =>
  vi.fn(async (input: URL | string) => {
    const body = pages[input.toString()];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body, { status: 200 });
  }) as unknown as typeof fetch;

type Named = FindAnswer["companies"][number];
const named = (name: string, country: string, domain: string, size: Named["size"] = "unknown"): Named => ({ name, country, domain, size, why: "Makes software for schools" });
/** A fake AI that names these companies. */
const namesThem = (companies: Named[]) =>
  vi.fn<ClaudeRunner>(async () => ({ json: { type: "result", subtype: "success", is_error: false, structured_output: { companies }, total_cost_usd: 0.05, usage: {} }, output: "", code: 0, durationMs: 5000 }));

/** A fake Claude that picks these names (by their text in the prompt) and records what it was shown. */
const fakeClaude = (pick: string[]) =>
  vi.fn<ClaudeRunner>(async (_args, prompt) => {
    const lines = [...prompt.matchAll(/^\[(\d+)\] (.+)$/gm)].map((m) => ({ n: Number(m[1]), name: m[2] }));
    const picks = lines.filter((l) => pick.some((p) => l.name.startsWith(p))).map((l) => ({ n: l.n, why: "Cloud software company" }));
    return { json: { type: "result", subtype: "success", is_error: false, structured_output: { picks }, total_cost_usd: 0.02, usage: {} }, output: "", code: 0, durationMs: 5000 };
  });

function job(company: string, countries: string[], extra: Partial<typeof jobs.$inferInsert> = {}) {
  db.insert(jobs)
    .values({ key: `${company}|${Math.random()}`, source: "web", sourceId: company, url: "https://jobs.example.com/1", title: "Backend Engineer", company, countries, ...extra })
    .run();
}

beforeEach(() => {
  db = openDb(":memory:");
  applyMigrations(db);
  // Every automatic task on: these tests follow the work that comes after other work, and the timers.
  setSetting(db, "autoTasks", Object.fromEntries(AUTO_TASKS.map((t) => [t, true])));
  fetcher.mockClear();
});

describe("finding companies", () => {
  it("reads the register first, adds your jobs' employers, then fills up from the AI's shortlist of the register", async () => {
    setSetting(db, "companiesPerRun", 5);
    job("Acme Software", ["nl"], { fit: { score: 81, skills: 80, level: 80, direction: 80, reasons: [], gaps: [], dealBreaker: null, model: "m", at: "2026-11-01T00:00:00Z" } });
    job("Acme Software", ["nl"]);
    job("Hooli", ["nl"]);
    job("Talent Bridge Recruitment", ["nl"]); // an agency: left out
    job("Remote Everywhere Co", ["nl", "de", "es"]); // a job in many countries says nothing of the place
    const claude = fakeClaude(["Globex"]);
    queueRun(db, "companies", { country: "nl", how: "register" });
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher, random: () => 0.5 }) });

    expect(fetcher).toHaveBeenCalledOnce();
    expect(getSetting(db, "registers").nl).toMatchObject({ listedOn: "2026-11-03", count: 4 });
    const found = db.select().from(companies).orderBy(companies.id).all();
    expect(found.map((c) => [c.name, c.source, c.sponsor])).toEqual([
      ["Acme Software", "jobs", "register"],
      ["Hooli", "jobs", "unknown"],
      ["Globex Cloud B.V.", "register", "register"],
    ]);
    expect(found[0]).toMatchObject({ registerName: "Acme Software B.V.", registerNumber: "12345678", stage: "found" });
    expect(found[2].why).toBe("Cloud software company");
    // Your jobs take two places of five at most; Acme isn't offered again: it's a company already.
    expect(claude.mock.calls[0][1]).toContain("Pick at most 3 of these 3 employers.");
    expect(claude.mock.calls[0][1]).not.toContain("Acme");
    expect(db.select().from(registerSeen).all()).toHaveLength(3);
    expect(db.select().from(claudeCalls).get()).toMatchObject({ purpose: "company-shortlist", ok: true });
    expect(db.select().from(notifications).get()).toMatchObject({ kind: "companies", title: "3 companies found in the Netherlands", href: "/companies?country=nl" });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "2 from your jobs. 1 shortlisted from the register. IND register of recognised sponsors read again: 4 sponsors. Research queued" });
  });

  it("queues no research while the automatic research is off", async () => {
    setSetting(db, "autoTasks", { research: false });
    setSetting(db, "companiesPerRun", 3);
    job("Acme Software", ["nl"]);
    queueRun(db, "companies", { country: "nl", how: "jobs" });
    await tick(db, { companies: companiesHandler({ runner: fakeClaude(["Globex"]), fetcher, random: () => 0.5 }) });
    expect(db.select().from(companies).all().length).toBeGreaterThan(0);
    expect(db.select().from(runs).all()).toHaveLength(1);
    expect(db.select().from(runs).get()!.summary).not.toMatch(/Research queued/);
  });

  it("never offers a register name twice, and asks nothing when you search your jobs only", async () => {
    setSetting(db, "companiesPerRun", 5);
    const claude = fakeClaude([]);
    queueRun(db, "companies", { country: "nl", how: "register" });
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher }) });
    queueRun(db, "companies", { country: "nl", how: "register" });
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher }) });
    // The first saw all 4 names and picked none; the second had none left, and the register was fresh.
    expect(claude).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(db.select().from(runs).orderBy(runs.id).all()[1].summary).toContain("No register names left to shortlist");

    job("Hooli", ["nl"]);
    queueRun(db, "companies", { country: "nl", how: "jobs" });
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher }) });
    expect(claude).toHaveBeenCalledOnce();
    expect(db.select({ name: companies.name }).from(companies).all()).toEqual([{ name: "Hooli" }]);
  });

  it("names employers in every country of your lists, keeping only those whose site names them", async () => {
    setSetting(db, "locationLists", lists(place("fr"), place("es", true), place("nl", true)));
    setSetting(db, "companyPrefs", { sizes: ["startup"], likes: "education", avoid: "gambling" });
    db.insert(companies).values({ country: "es", name: "Initech", key: "initech", source: "jobs" }).run();
    job("Hooli", ["fr"]);
    const claude = namesThem([
      named("Globex", "ES", "https://www.globex.example/about", "startup"),
      named("Umbrella", "fr", "umbrella.example"), // its site names someone else
      named("Vandelay", "nl", "vandelay.example"), // no such site
      named("Soylent", "fr", "soylent.example"), // for sale
      named("Initech", "fr", "initech.example"), // yours already, in another country
      named("Acme", "it", "acme.example"), // not a country of yours
      named("Talent Bridge Recruitment", "es", "talentbridge.example"),
      named("Acme Software", "nl", "acme.example", "large"),
    ]);
    const pages = web({
      "https://ind.nl/en/public-register-recognised-sponsors/public-register-work": IND_PAGE,
      "https://globex.example/": "<title>Globex</title><p>Software for schools</p>",
      "https://umbrella.example/": "<p>Welcome to Parapluie</p>",
      "https://soylent.example/": "<p>soylent.example: this domain is for sale</p>",
      "https://acme.example/": "<html><head><title>Acme Software</title></head><body><script>app()</script></body></html>",
    });
    queueRun(db, "companies", {});
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher: pages, gapMs: 0 }) });

    const found = db.select().from(companies).orderBy(companies.id).all().slice(1);
    expect(found.map((c) => [c.name, c.country, c.source, c.website, c.size, c.sponsor])).toEqual([
      ["Hooli", "fr", "jobs", null, null, "unknown"],
      ["Globex", "es", "ai", "globex.example", "startup", "unknown"],
      ["Acme Software", "nl", "ai", "acme.example", "large", "register"],
    ]);
    const [args, prompt] = claude.mock.calls[0];
    expect(prompt).toContain("Countries, these first: Spain (es), Netherlands (nl). Then: France (fr).");
    expect(prompt).toContain("Already known, leave out: Hooli; Initech.");
    expect(args.join(" ")).toContain("Sectors and kinds of company they like: education");
    expect(args.join(" ")).toContain("Size: startup");
    expect(db.select().from(claudeCalls).get()).toMatchObject({ purpose: "company-find" });
    expect(db.select().from(runs).get()!.summary).toContain("1 from your jobs. 2 named by the AI (3 left out: no site that names them)");
    expect(db.select().from(notifications).get()).toMatchObject({ title: "3 companies found", href: "/companies" });
  });

  it("searches the web only when you ask for it", async () => {
    setSetting(db, "locationLists", lists(place("es")));
    const claude = namesThem([named("Globex", "es", "globex.example")]);
    queueRun(db, "companies", { country: "se", how: "web" });
    await tick(db, { companies: companiesHandler({ runner: claude, fetcher: web({ "https://globex.example/": "Globex" }), gapMs: 0 }) });
    expect(claude.mock.calls[0][0].join(" ")).toContain("WebSearch");
    expect(claude.mock.calls[0][1]).toContain("Countries: Sweden (se).");
    // You asked for Sweden: one in Spain doesn't count.
    expect(db.select().from(companies).all()).toEqual([]);
    expect(db.select().from(claudeCalls).get()).toMatchObject({ purpose: "company-web" });
  });

  it("goes on without a register it can't read, and says so", async () => {
    job("Hooli", ["nl"]);
    queueRun(db, "companies", { country: "nl", how: "jobs" });
    await tick(db, { companies: companiesHandler({ fetcher: web({}) }) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done" });
    expect(db.select().from(runs).get()!.summary).toMatch(/^1 from your jobs\. IND register of recognised sponsors not read: /);
  });

  it("takes a good employer elsewhere before a poor one in a focus country", async () => {
    setSetting(db, "companiesPerRun", 2);
    setSetting(db, "locationLists", lists(place("es", true), place("fr")));
    const scored = (score: number) => ({ fit: { score, skills: score, level: score, direction: score, reasons: [], gaps: [], dealBreaker: null, model: "m", at: "2026-11-01T00:00:00Z" } });
    job("Poor", ["es"], scored(40));
    job("Good", ["es"], scored(70));
    job("Better", ["fr"], scored(85));
    queueRun(db, "companies", { how: "jobs" });
    await tick(db, { companies: companiesHandler({ fetcher }) });
    expect(db.select({ name: companies.name }).from(companies).all().map((c) => c.name)).toEqual(["Good", "Better"]);
  });

  it("says what is missing when your lists name no country", async () => {
    queueRun(db, "companies", { how: "jobs" });
    await tick(db, { companies: companiesHandler({ fetcher }) });
    expect(db.select().from(runs).get()!.error).toContain("name no country");
  });

  it("shares the places: two in three for the focus countries in turn, the rest to the best elsewhere", () => {
    const at = (country: string, n: number) => Array.from({ length: n }, (_, i) => ({ country, i }));
    const picked = (list: { country: string }[], focus: string[], most: number) => spread(list, focus, most).map((x) => x.country).join(" ");
    expect(picked([...at("de", 5), ...at("nl", 1), ...at("fr", 5)], ["nl", "de"], 6)).toBe("nl de de de fr fr");
    expect(picked([...at("de", 5), ...at("fr", 1)], ["de"], 6)).toBe("de de de de de fr");
    expect(picked([...at("de", 1), ...at("fr", 5)], ["de"], 6)).toBe("de fr fr fr fr fr");
    expect(picked(at("fr", 3), [], 2)).toBe("fr fr");
  });

  it("reads a register again on its own when asked", async () => {
    queueRun(db, "register", { country: "nl" });
    await tick(db, { register: registerHandler(fetcher) });
    expect(db.select().from(runs).get()).toMatchObject({ status: "done", summary: "IND register of recognised sponsors: 4 sponsors" });
  });

  it("fails plainly when the register can't be read, and keeps the old copy", async () => {
    queueRun(db, "register", { country: "nl" });
    await tick(db, { register: registerHandler(fetcher) });
    queueRun(db, "register", { country: "nl" });
    await tick(db, { register: registerHandler(async () => new Response("", { status: 500 })) });
    expect(db.select().from(runs).orderBy(runs.id).all()[1]).toMatchObject({ status: "failed", error: "ind.nl answered 500." });
    expect(getSetting(db, "registers").nl?.count).toBe(4);
  });
});

describe("the company tracker", () => {
  it("moves a company along, and back when you remove a move", () => {
    const id = db.insert(companies).values({ country: "nl", name: "Acme", key: "acme", source: "jobs" }).returning({ id: companies.id }).get().id;
    addCompanyStep(db, id, { stage: "researched", note: null });
    addCompanyStep(db, id, { stage: "contacted", note: "Wrote to Dana Tester" });
    addCompanyStep(db, id, { stage: null, note: "Waiting" });
    expect(db.select().from(companies).where(eq(companies.id, id)).get()?.stage).toBe("contacted");
    const steps = stepsOf(db, id);
    removeCompanyStep(db, steps[1].id);
    expect(db.select().from(companies).where(eq(companies.id, id)).get()?.stage).toBe("researched");
    removeCompanyStep(db, steps[0].id);
    expect(db.select().from(companies).where(eq(companies.id, id)).get()?.stage).toBe("found");
  });
});
