import { testCandidate } from "@/candidate/fakes";
import { describe, expect, it } from "vitest";
import { testCv } from "@/draft/fakes";
import { appliedOn, appliedWhen, messageFlags, messagePrompt, messageSystem, NOTE_CHARS, plainRole } from "./message";

const sources = `Test Person, graduate software engineer.\nBackend Engineer at Acme. Our platform team builds APIs.\n${appliedOn("2026-11-02T10:00:00.000Z")}`;
const dana = { name: "Dana Tester" };
const good = {
  subject: "Backend Engineer application",
  email: "Hi Dana,\n\nI applied for the Backend Engineer role on 2 Nov 2026. I built a FastAPI service at Acme & Co. I can send anything else you need.\n\nBest regards,\nTest Person",
  note: "Hi Dana, I applied for the Backend Engineer role at Acme and would like to connect.",
  followUp: "Hi Dana, thanks for connecting. I applied for the Backend Engineer role and can share more about my FastAPI work.",
};

describe("the messages' checks", () => {
  it("pass a message that keeps to the facts, the lengths and the greeting", () => {
    expect(messageFlags(good, dana, sources, testCv())).toEqual([]);
  });

  it("flag a note LinkedIn won't take, a missing greeting, a made-up number, an unshown skill and a referral ask", () => {
    const flags = messageFlags(
      {
        ...good,
        note: `Hi Dana, ${"x".repeat(NOTE_CHARS)}`,
        followUp: "Thanks for connecting. I cut costs by 35% with Go. Could you refer me for the role?",
      },
      dana,
      sources,
      testCv(),
    );
    expect(flags.map((f) => f.label)).toEqual([
      '"35" is not in your profile, your CV or the posting',
      '"Go" is named, but none of your job or project lines show you used it',
      `The LinkedIn note has ${"Hi Dana, ".length + NOTE_CHARS} characters: LinkedIn takes ${NOTE_CHARS}`,
      "The LinkedIn message doesn't greet Dana by name",
      "It asks for a referral before they replied: keep that for the referral ask",
    ]);
  });

  it("flag the stock phrases that make a message read as mass-written", () => {
    const flags = messageFlags({ ...good, email: good.email.replace("I can send anything else you need.", "That maps directly to the role at an innovative company. I'm happy to talk.") }, dana, sources, testCv());
    expect(flags.map((f) => f.label)).toEqual(['A stock phrase: "maps directly"', 'A stock phrase: "innovative"']);
  });

  it("flag a technical word in a recruiter's texts, unless the role's name has it", () => {
    const recruiter = { ...dana, kind: "recruiter" as const };
    const flags = messageFlags(good, recruiter, sources, testCv(), "Backend Engineer");
    expect(flags).toEqual([{ check: "writing", label: '"FastAPI" is a technical word a recruiter may not know: say what it does instead', evidence: "I built a FastAPI service at Acme & Co." }]);
    expect(messageFlags(good, recruiter, sources, testCv(), "FastAPI Developer")).toEqual([]);
    expect(messageFlags(good, { ...dana, kind: "hiring manager" }, sources, testCv(), "Backend Engineer")).toEqual([]);
  });

  it("keep a team member's referral ask, greeted and checked, and flag one for anyone else", () => {
    const referral = "Hi Dana, thanks for your answer. I applied for the Backend Engineer role. Would you be open to referring me? A no is fine.";
    expect(messageFlags({ ...good, referral }, { ...dana, kind: "team member" }, sources, testCv())).toEqual([]);
    expect(messageFlags({ ...good, referral: "Thanks. Could you refer me?" }, { ...dana, kind: "team member" }, sources, testCv()).map((f) => f.label)).toEqual([
      "The referral ask doesn't greet Dana by name",
    ]);
    expect(messageFlags({ ...good, referral }, { ...dana, kind: "recruiter" }, sources, testCv()).map((f) => f.label)).toEqual([
      '"FastAPI" is a technical word a recruiter may not know: say what it does instead',
      "A referral ask for a recruiter: only a team member refers",
    ]);
  });
});

describe("when you applied, in a message's words", () => {
  const today = new Date(2026, 10, 16, 12);
  it.each([
    [new Date(2026, 10, 16, 8), "today"],
    [new Date(2026, 10, 15, 23), "yesterday"],
    [new Date(2026, 10, 12, 9), "a few days ago"],
    [new Date(2026, 10, 7, 9), "last week"],
    [new Date(2026, 9, 20, 9), "recently"],
  ])("%s is %s", (sent, words) => {
    expect(appliedWhen(sent.toISOString(), today)).toBe(words);
  });
});

describe("the messages' request", () => {
  it("names the application, its day, the letter and the people by number, and keeps the rules by role", () => {
    const prompt = messagePrompt(
      { title: "Backend Engineer (m/f/d)", company: "Acme GmbH", location: "Berlin", description: "Our platform team builds APIs.", sentAt: "2026-11-02T10:00:00.000Z" },
      { company: "Acme", role: "Backend Engineer", greeting: "Dear Acme,", paragraphs: ["I build APIs with FastAPI."] },
      true,
      [
        { name: "Dana Tester", role: "Head of Talent", kind: "recruiter", why: "Runs hiring" },
        { name: "Kai Example", role: "Engineer", kind: "team member", why: null },
      ],
      new Date("2026-11-08T09:00:00.000Z"),
    );
    expect(prompt).toContain("The candidate applied for Backend Engineer at Acme (Berlin). Say they applied a few days ago. The company confirmed it received the application.");
    expect(prompt).not.toContain("2 Nov");
    expect(prompt).toContain("I build APIs with FastAPI.");
    expect(prompt).toContain("[1] Dana Tester, Head of Talent (recruiter). Why them: Runs hiring");
    expect(prompt).toContain("[2] Kai Example, Engineer (team member).");
    const system = messageSystem("Test Person, graduate.", testCv(), testCandidate);
    expect(system).toContain("never ask a team member for a job, a referral or an introduction.");
    expect(system).toContain(`at most ${NOTE_CHARS} characters`);
    expect(system).toContain('"Test Person" on the last line');
    expect(messageSystem("Test Person, graduate.", { ...testCv(), signAs: "Robin Doe" }, testCandidate)).toContain('"Robin Doe" on the last line');
    expect(system).toContain("if sponsorship isn't possible, they would be grateful to hear of other companies that sponsor");
    expect(system).toContain("happy to answer any questions, or to have a quick call");
  });

  it("writes a role's name without a dash, which the checks would flag", () => {
    const prompt = messagePrompt({ title: "AI Engineer – Agents", company: "Acme", location: null, description: null, sentAt: "2026-11-16T10:00:00.000Z" }, undefined, false, [], new Date("2026-11-16T12:00:00.000Z"));
    expect(prompt).toContain("The candidate applied for AI Engineer, Agents at Acme. Say they applied today.");
    expect(plainRole("Backend Engineer - Payments")).toBe("Backend Engineer, Payments");
    expect(plainRole("Full-Stack Developer")).toBe("Full-Stack Developer");
  });
});
