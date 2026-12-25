/** A made-up candidate's CV for the tests: the same shape as private/cv.json, none of your data. */
import type { Cv } from "@/profile/cv";

export const testCv = (): Cv => ({
  name: "Test Person",
  headline: "Software Engineer | Backend & Web",
  contact: {
    location: "Exampletown, Nowhere",
    phone: "(+000) 12 345 678",
    email: "test.person@example.com",
    links: [{ label: "GitHub", url: "https://github.com/example" }],
  },
  summaries: {
    backend: "Backend engineer building **APIs with Python and FastAPI** and C# services.",
    web: "Web engineer building **React and Next.js** apps on Node.js.",
  },
  skills: [
    { label: "Languages", items: ["Python", "TypeScript", "C#", "Go"] },
    { label: "Back-End", items: ["FastAPI", "Node.js", "REST APIs"] },
  ],
  experience: [
    {
      id: "acme",
      role: "Software Engineering Intern",
      company: "Acme & Co",
      place: "Exampletown",
      dates: "Mar 2025 – Sep 2025",
      show: 3,
      lines: [
        "Built a **FastAPI** service handling 40 requests per second.",
        "Wrote 12 data pipelines in Python for 50% faster reports.",
        "Built a React dashboard for the support team.",
        "Served 40 requests per second from one **FastAPI** service.",
        "Cut deploy time with a CI pipeline in GitHub Actions.",
      ],
    },
  ],
  projects: [{ id: "site", name: "Personal Site", links: [{ label: "Live", url: "https://example.com/#home" }], show: 1, lines: ["A personal site in Next.js."] }],
  education: [{ degree: "Engineering Diploma in Software", school: "Example Institute — Exampletown", dates: "2021 – 2026" }],
  languages: ["English (Fluent)"],
  softSkills: ["Teamwork", "Autonomy"],
});
