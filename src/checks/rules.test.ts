import { describe, expect, it } from "vitest";
import { testCandidate, testPlaces } from "@/candidate/fakes";
import { placeCheck as placeCheckIn, postingLanguage, postingPlaceCheck as postingPlaceCheckIn, sentences, textChecks, titleChecks, type CheckInput } from "./rules";

const job = (over: Partial<CheckInput> = {}): CheckInput => ({
  title: "Junior Backend Engineer",
  location: "Amsterdam, North Holland, Netherlands",
  countries: ["nl"],
  workMode: "onsite",
  seniority: null,
  description: null,
  details: {},
  ...over,
});
const placeCheck = (input: CheckInput) => placeCheckIn(input, testPlaces);
const postingPlaceCheck = (input: CheckInput) => postingPlaceCheckIn(input, testPlaces);
const labels = (input: Partial<CheckInput>) => textChecks(job(input), testCandidate).map((r) => `${r.effect}: ${r.label}`);
const text = (description: string, over: Partial<CheckInput> = {}) => labels({ description, ...over });

describe("title checks", () => {
  it("drop senior titles, unless the title also says junior or graduate", () => {
    expect(titleChecks(job({ title: "Senior Software Engineer" }), testCandidate)).toMatchObject([{ effect: "drop", label: "Senior title" }]);
    expect(titleChecks(job({ title: "Tech Lead, Payments" }), testCandidate)).toMatchObject([{ label: "Senior title" }]);
    expect(titleChecks(job({ title: "Engineering Manager" }), testCandidate)).toMatchObject([{ label: "Senior title" }]);
    expect(titleChecks(job({ title: "Software Engineer" }), testCandidate)).toEqual([]);
    expect(titleChecks(job({ title: "Graduate Software Engineer - Lead Generation Team" }), testCandidate)).toEqual([]);
    expect(titleChecks(job({ title: "Software Engineer", seniority: "Director" }), testCandidate)).toMatchObject([{ label: "Senior role" }]);
  });

  it("drop internships, but not graduate trainee programmes", () => {
    expect(titleChecks(job({ title: "Software Engineering Intern" }), testCandidate)).toMatchObject([{ label: "Internship" }]);
    expect(titleChecks(job({ title: "Werkstudent Backend (m/w/d)" }), testCandidate)).toMatchObject([{ label: "Internship" }]);
    expect(titleChecks(job({ title: "Backend Developer", seniority: "Internship" }), testCandidate)).toMatchObject([{ label: "Internship" }]);
    expect(titleChecks(job({ title: "Graduate Trainee Software Developer" }), testCandidate)).toEqual([]);
  });
});

describe("the place check", () => {
  it("keeps your places, and drops jobs elsewhere, on-site or remote", () => {
    expect(placeCheck(job())).toBeNull();
    expect(placeCheck(job({ location: "Doha, Qatar", countries: [] }))).toBeNull();
    expect(placeCheck(job({ location: "Vancouver, British Columbia, Canada", countries: ["ca"] }))).toBeNull();
    expect(placeCheck(job({ location: "European Union", countries: [] }))).toBeNull();
    expect(placeCheck(job({ location: "Toronto, Ontario, Canada", countries: ["ca"] }))).toMatchObject({ effect: "drop", label: "Outside your places" });
    expect(placeCheck(job({ location: "Austin, Texas, United States", countries: ["us"] }))).toMatchObject({ effect: "drop" });
    expect(placeCheck(job({ location: "United States", countries: ["us"], workMode: "remote" }))).toMatchObject({ effect: "drop", label: "Remote, only from United States" });
    expect(placeCheck(job({ location: "Mossel Bay, South Africa", countries: [], workMode: "remote" }))).toMatchObject({ effect: "drop", label: "Remote, only from South Africa" });
    expect(placeCheck(job({ location: "Remote", countries: [], workMode: "remote" }))).toBeNull();
    expect(placeCheck(job({ location: "Somewhere", countries: [] }))).toBeNull();
  });

  it("read the source's note on where a remote job can be done from", () => {
    const remote = (remoteNote: string) => placeCheck(job({ location: "Remote", countries: [], workMode: "remote", details: { remoteNote } }));
    expect(remote("Fully remote within South Africa only")).toMatchObject({ effect: "drop", label: "Remote, only from South Africa", evidence: "Fully remote within South Africa only" });
    expect(remote("Remote within EU timezones")).toMatchObject({ effect: "flag", label: "Remote with a limit" });
    expect(remote("Open to candidates in Tunisia or Morocco")).toMatchObject({ effect: "flag" });
    expect(remote("CET working hours")).toMatchObject({ effect: "flag" });
  });
});

describe("language checks", () => {
  it("drop a language he doesn't speak when it is clearly required", () => {
    expect(text("Fluent German (C1) is required.")).toEqual(["drop: Requires German"]);
    expect(text("You speak Dutch and English fluently.")).toEqual(["drop: Requires Dutch"]);
    expect(text("Excellent written and spoken Swedish skills")).toEqual(["drop: Requires Swedish"]);
    expect(text("Sehr gute Deutschkenntnisse in Wort und Schrift")).toContain("drop: Requires German");
  });

  it("keep it when the language is only nice to have, or not about speaking it", () => {
    expect(text("German is a plus.")).toEqual([]);
    expect(text("Fluent English is required; Dutch is nice to have.")).toEqual([]);
    expect(text("Knowledge of Spanish would be an advantage.")).toEqual([]);
    expect(text("We are a German company with a strong engineering culture and great skills in testing.")).toEqual([]);
    expect(text("Polish the UI and must write strong tests.")).toEqual([]);
    expect(text("Fluent English is required.")).toEqual([]);
  });

  it("keep it when the posting says the language isn't needed, or either it or English will do (as real postings put it)", () => {
    expect(text("Your English skills are on point (no Dutch required)")).toEqual([]);
    expect(text("Looking for: new grads with strong fundamentals, fluent English (no Spanish required), a builder mentality.")).toEqual([]);
    expect(text("You don't need to speak German: our working language is English and fluency in it is required.")).toEqual([]);
    expect(text("Dutch is not required, fluent English is.")).toEqual([]);
    expect(text("Advanced German and/or English (B2+) (required)")).toEqual([]);
    expect(text("Proficiency in French, German or other languages")).toEqual([]);
    expect(text("Dedicated courses to help you build your German skills, supporting both personal and professional growth")).toEqual([]);
    expect(text("Flüssige Englischkenntnisse in Wort und Schrift sind erforderlich, Deutschkenntnisse sind wünschenswert.")).toEqual([]);
    expect(text("Verhandlungssichere Englischkenntnisse, Deutschkenntnisse von Vorteil")).toEqual([]);
    expect(text("Een goede beheersing van het Engels; Nederlands is een pré.")).toEqual([]);
    expect(text("Your English is fluent (no French required).")).toEqual([]);
    // Still dropped: the language really is needed, even beside English, or "without" it you can't be considered.
    expect(text("Fluent German required; no Dutch needed.")).toEqual(["drop: Requires German"]);
    expect(text("Proficiency in Dutch and English (spoken and written) is required")).toEqual(["drop: Requires Dutch"]);
    expect(text("Applications without German cannot be considered: fluent German (C1) required.")).toEqual(["drop: Requires German"]);
    expect(text("Fluent German or Dutch is required.")).toEqual(["drop: Requires German", "drop: Requires Dutch"]);
  });

  it("flag French above his level, which lowers the fit but isn't a deal-breaker", () => {
    expect(text("Professional proficiency in French and English is required.")).toEqual(["flag: French at a professional level"]);
    expect(text("French is a plus.")).toEqual([]);
  });

  it("drop a posting written in a language he doesn't speak, but not in English or French", () => {
    expect(labels({ description: "Build APIs.", details: { postingLanguage: "de" } })).toEqual(["drop: Posting written in German"]);
    expect(labels({ description: "Build APIs.", details: { postingLanguage: "en" } })).toEqual([]);
    expect(labels({ description: "Build APIs.", details: { postingLanguage: "fr" } })).toEqual([]);
    expect(textChecks(job({ description: "Wir suchen dich.\nDu baust APIs.", details: { postingLanguage: "de" } }), testCandidate)[0].evidence).toBe("Wir suchen dich. Du baust APIs.");
    const dutch = "Wij zoeken een junior developer voor ons team. Je werkt met Python en een moderne stack. ".repeat(4);
    expect(postingLanguage(job({ description: dutch }))).toBe("nl");
  });
});

describe("citizenship checks", () => {
  it("drop a clearance, nationals-only roles and required citizenship", () => {
    expect(text("Candidates must hold or be able to obtain SC clearance.")).toEqual(["drop: Security clearance"]);
    expect(text("This role is open to UAE Nationals only.")).toEqual(["drop: Nationals only"]);
    expect(text("Applicants must be EU citizens.")).toEqual(["drop: Citizenship or residency required"]);
  });

  it("keep equal-opportunity wording, and leave 'citizen or work permit' to the sponsorship check", () => {
    expect(text("We hire without regard to race, religion, national origin or citizenship status.")).toEqual([]);
    expect(text("You must be an EU citizen or hold a valid work permit.")).toEqual(["drop: Won't sponsor a visa"]);
  });
});

describe("sponsorship checks", () => {
  it("drop on-site jobs that won't sponsor, and only flag remote ones", () => {
    expect(text("Unfortunately we are unable to sponsor visas.")).toEqual(["drop: Won't sponsor a visa"]);
    expect(text("You must have the right to work in the UK.")).toEqual(["drop: Won't sponsor a visa"]);
    expect(text("Candidates must be authorized to work in Germany.", { workMode: "hybrid" })).toEqual(["drop: Won't sponsor a visa"]);
    expect(text("We do not offer visa sponsorship.", { workMode: "remote" })).toEqual(["flag: Remote, but needs an existing right to work"]);
  });

  it("flag the good news", () => {
    expect(text("Visa sponsorship is available for this role.")).toEqual(["flag: Mentions visa sponsorship or relocation"]);
    expect(text("We offer a relocation package.")).toEqual(["flag: Mentions visa sponsorship or relocation"]);
  });
});

describe("other checks", () => {
  it("drop closed postings", () => {
    expect(text("This position has been filled.")).toEqual(["drop: Closed"]);
  });

  it("read freehire's requirements too", () => {
    expect(labels({ description: "Build APIs.", details: { requirements: [{ text: "Fluent German", priority: "required" }] } })).toEqual(["drop: Requires German"]);
    expect(labels({ description: "Build APIs.", details: { requirements: [{ text: "German", priority: "preferred" }] } })).toEqual([]);
  });

  it("split postings into sentences", () => {
    expect(sentences("About us\n- Fluent German. You build APIs!\n\n* Remote")).toEqual(["About us", "Fluent German.", "You build APIs!", "Remote"]);
  });
});

describe("a remote job whose posting says otherwise", () => {
  const remote = (description: string) => postingPlaceCheck(job({ location: "Mexico", countries: ["mx", "de", "nl"], workMode: "remote", description }));

  it("is flagged when the posting says on-site or hybrid in your places", () => {
    expect(remote("*Job Type:* Full-time\n\n*Location:* On-site in Berlin, Germany\n\nWe are seeking")).toEqual({ rule: "work-mode", effect: "flag", label: "Posting says on-site, not remote", evidence: "Location: On-site in Berlin, Germany" });
    expect(remote("Work model: hybrid, 3 days in our Amsterdam office")).toMatchObject({ label: "Posting says hybrid, not remote" });
  });

  it("is dropped when that line names only countries outside your places", () => {
    expect(remote("Location: On-site in Mexico City, Mexico")).toMatchObject({ effect: "drop", label: "On-site outside your places" });
  });

  it("is left alone when the posting says remote too, or says nothing of it", () => {
    expect(remote("Location: hybrid or remote from anywhere in Europe")).toBeNull();
    expect(remote("We build APIs with Python. On-site lunch every Friday.")).toBeNull();
    expect(postingPlaceCheck(job({ description: "Location: On-site in Berlin" }))).toBeNull();
  });
});

describe("a long list of countries in a label", () => {
  it("names three and counts the rest, while the evidence keeps them all", () => {
    const r = placeCheck(job({ location: null, countries: ["us", "ca", "mx", "br", "ar"], workMode: "remote" }));
    expect(r).toMatchObject({ label: "Remote, only from United States, Canada, Mexico and 2 more" });
    expect(r?.evidence).toContain("Argentina");
  });
});
