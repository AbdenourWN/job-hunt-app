/**
 * For the desktop program's test (desktop/smoke.mjs): puts an invented job and draft in the data folder named by
 * JOB_HUNT_HOME, and asks the worker to rebuild the draft, which makes its PDFs without any AI. With --keys it saves
 * invented keys too, which the uninstaller's test (desktop/test-pages.mjs) looks for afterwards.
 */
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyMigrations, openDb } from "@/db/client";
import { saveDraft } from "@/db/drafts";
import { saveFound } from "@/db/jobs";
import { queueRun } from "@/db/runs";
import { setSetting } from "@/db/settings";
import { jobs } from "@/db/schema";
import { defaultChoice } from "@/draft/cv";
import { testCv } from "@/draft/fakes";
import { homePath } from "@/lib/home";
import { freehireJob } from "@/sources/fakes";
import { toFoundJob } from "@/sources/freehire";
import { saveSetup } from "@/setup/state";

// Only a new, empty folder: never somebody's own data.
if (!process.env.JOB_HUNT_HOME || existsSync(homePath("private", "cv.json"))) throw new Error("JOB_HUNT_HOME must name a test folder without a CV.");
const db = openDb();
applyMigrations(db);
if (db.select().from(jobs).limit(1).get()) throw new Error("That data folder already has jobs.");

const cv = testCv();
writeFileSync(homePath("private", "cv.json"), JSON.stringify(cv), "utf8");
writeFileSync(homePath("private", "profile.md"), "Test Person, software engineer. Built a FastAPI service at Acme.", "utf8");
saveFound(db, toFoundJob(freehireJob()), null);
const before = "I built a FastAPI service at Acme.";
const draftId = saveDraft(db, {
  jobId: db.select().from(jobs).get()!.id,
  cv: defaultChoice(cv),
  letter: { company: "Acme", role: "Junior Backend Engineer", greeting: "Dear Hiring Team at Acme,", paragraphs: [`${before} It runs on Python.`] },
  answers: [],
  keywords: ["Python", "FastAPI"],
  folder: null,
  flags: [],
  model: "none",
  fixes: { items: [{ kind: "words", flags: [], before, after: "I wrote a FastAPI service at Acme." }], rejected: 0, at: new Date().toISOString() },
});
// Until setup is finished every page leads to it, and drafts wait for an AI that has answered. None is asked here.
const now = new Date().toISOString();
saveSetup(db, (s) => ({ ...s, aiTestedAt: now, finishedAt: now }));
// Its backups go beside the test's folder, never in this computer's Documents.
setSetting(db, "backup", { every: "day", folder: path.resolve(homePath("..", "backups")) });
if (process.argv.includes("--keys")) {
  setSetting(db, "aiProviders", [{ id: "a", name: "An AI", baseUrl: "https://ai.example", apiKey: "test-secret-ai" }]);
  setSetting(db, "gmail", { refreshToken: "test-secret-gmail", email: "test@example.com", connectedAt: now });
  writeFileSync(homePath("private", "google-oauth.json"), '{"secret":"test-secret-google"}', "utf8");
}
queueRun(db, "revise", { draftId, picks: [0] });
db.$client.close();
process.exit(0);
