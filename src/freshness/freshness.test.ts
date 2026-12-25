import { describe, expect, it } from "vitest";
import { experienceAsked } from "@/fit/facts";
import type { FreehireStatus } from "@/sources/freehire";
import { postingDeadline } from "./deadline";
import { DROP_UNDER, judge, LINKEDIN_LIVE_ODDS } from "./judge";
import { openOdds, survival } from "./model";

const posted = new Date("2026-11-01T09:00:00Z");
const at = (text: string) => postingDeadline(text, posted)?.at.toISOString().slice(0, 10) ?? null;

describe("the deadline a posting states", () => {
  it("reads the usual ways of writing it", () => {
    expect(at("Application Deadline:** 2026-11-30")).toBe("2026-11-30");
    expect(at("Deadline for applications: 29 November 2026")).toBe("2026-11-29");
    expect(at("Last day to apply: 22nd of November 2026")).toBe("2026-11-22");
    expect(at("The application deadline is November 23rd 2026.")).toBe("2026-11-23");
    expect(at("Apply by: 29.11.2026")).toBe("2026-11-29");
    expect(at("Bewerbungsfrist: 15.12.2026")).toBe("2026-12-15");
    expect(at("Sista ansökningsdag: 2026-12-01")).toBe("2026-12-01");
    expect(at("Reageer vóór 12 december 2026")).toBe("2026-12-12");
  });

  it("places a day without its year on or after the posting date", () => {
    expect(at("Application deadline: 29 November")).toBe("2026-11-29");
    expect(at("Application deadline: 5 October")).toBe("2027-10-05");
  });

  it("ignores the word in passing and dates it can't read whole", () => {
    expect(at("You work well under tight deadlines and ship on time.")).toBeNull();
    expect(at("We have deadlines, quality and safety in mind.")).toBeNull();
    expect(at("Closing date: to be announced")).toBeNull();
    expect(at("Application deadline: 31.02.2026")).toBeNull();
    expect(postingDeadline(null, posted)).toBeNull();
  });
});

describe("the experience a posting asks for", () => {
  it("quotes it, and leaves out the company's own history", () => {
    expect(experienceAsked("Requirements\n4+ years of experience in software development\nPython")).toEqual(["4+ years of experience in software development"]);
    expect(experienceAsked("With over 50 years of experience, we build ships.\n1–3 years of software engineering experience, including internships")).toEqual([
      "1–3 years of software engineering experience, including internships",
    ]);
    expect(experienceAsked("Mindestens 3 Jahre Berufserfahrung in Java")).toEqual(["Mindestens 3 Jahre Berufserfahrung in Java"]);
    expect(experienceAsked("Great team, free lunch.")).toEqual([]);
    expect(experienceAsked("In just over 5 years our client has established themselves as a leader.")).toEqual([]);
    expect(experienceAsked("Over 3 years of experience as a software engineer")).toEqual(["Over 3 years of experience as a software engineer"]);
  });
});

describe("the open-odds model", () => {
  it("gives a younger posting better odds, and a posting confirmed live today full odds", () => {
    expect(survival(2)).toBeGreaterThan(survival(20));
    expect(survival(20)).toBeGreaterThan(survival(60));
    expect(openOdds({ ageDays: 40, unseenDays: 0 })).toBe(100);
    expect(openOdds({ ageDays: 40, unseenDays: 10 })).toBeGreaterThan(openOdds({ ageDays: 40 }));
    expect(openOdds({ ageDays: 30, reposts: 3 })).toBeLessThan(openOdds({ ageDays: 30 }));
  });

  it("lowers the odds of one freehire hasn't seen for long, as freehire usually notices a closing within days", () => {
    expect(openOdds({ ageDays: 22, unseenDays: 1 })).toBeGreaterThan(90);
    expect(openOdds({ ageDays: 22, unseenDays: 14 })).toBeLessThan(50);
  });

  it("keeps the measured share open at each age (fitted to this app's jobs)", () => {
    expect(Math.round(survival(7) * 100)).toBe(84);
    expect(Math.round(survival(30) * 100)).toBe(57);
  });
});

const now = new Date("2026-11-25T12:00:00Z");
const job = (over: { postedAt?: string; firstSeenAt?: string; description?: string | null } = {}) => ({
  postedAt: "2026-11-10T00:00:00Z",
  firstSeenAt: "2026-11-11T00:00:00Z",
  description: "We build APIs.",
  ...over,
});
const status = (over: Partial<FreehireStatus> = {}): FreehireStatus => ({ closedAt: null, lastSeenAt: "2026-11-25T12:00:00Z", reality: "stale", reposts: 1, fakeFreshness: false, ghost: [], link: "https://boards.example.com/acme/1", ...over });

describe("judging a job", () => {
  it("drops one a source says closed, with the proof", () => {
    const closed = judge(job(), { read: "freehire", status: status({ closedAt: "2026-11-15T03:00:00Z" }) }, now);
    expect(closed.freshness).toMatchObject({ odds: 0, proof: "freehire saw it close on 2026-11-15", read: "freehire" });
    expect(closed.drop).toEqual({ rule: "closed", effect: "drop", label: "Closed", evidence: "freehire saw it close on 2026-11-15" });
    expect(judge(job(), { read: "freehire", status: null }, now).drop?.evidence).toBe("freehire no longer knows this posting");
    expect(judge(job(), { read: "linkedin", posting: null }, now).drop?.evidence).toBe("LinkedIn says this job no longer exists");
  });

  it("drops one whose stated deadline has passed, whatever the source says", () => {
    const passed = judge(job({ description: "Apply by 20 November 2026." }), { read: "freehire", status: status() }, now);
    expect(passed.drop).toMatchObject({ rule: "closed", label: "Closed" });
    expect(passed.drop?.evidence).toContain("2026-11-20");
  });

  it("keeps one LinkedIn still takes applications for", () => {
    const live = judge(job(), { read: "linkedin", posting: { title: null, company: null, location: null, description: "x", closed: false, seniority: null, employmentType: null, companyLinkedIn: null } }, now);
    expect(live).toMatchObject({ freshness: { odds: LINKEDIN_LIVE_ODDS, proof: null }, drop: null });
  });

  it("trusts freehire's sighting only when freehire looked at it again after the app found it", () => {
    const seenToday = judge(job(), { read: "freehire", status: status() }, now);
    expect(seenToday.freshness.odds).toBe(100);
    expect(seenToday.freshness.signals).toContain("freehire confirmed it live today");
    // Last seen before the app found it: freehire may never read that source again.
    const readOnce = judge(job(), { read: "freehire", status: status({ lastSeenAt: "2026-11-10T05:00:00Z" }) }, now);
    expect(readOnce.freshness.odds).toBe(openOdds({ ageDays: 15.5 }));
    expect(readOnce.freshness.signals).toContain("freehire hasn't looked at it again since the app found it");
  });

  it("drops one the model finds very unlikely to be open, as probably expired", () => {
    const old = judge(job({ postedAt: "2026-01-01T00:00:00Z", firstSeenAt: "2026-01-02T00:00:00Z" }), { read: "posting" }, now);
    expect(old.freshness.odds).toBeLessThan(DROP_UNDER);
    expect(old.drop).toMatchObject({ rule: "expired", label: "Probably expired" });
  });
});
