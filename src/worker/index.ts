/**
 * The worker: the background program that does the app's long work (collecting jobs, the free
 * checks, the fit check, drafting, a job you pasted, filling forms, Gmail checks, a draft's fixes, contact searches, Mailmeteor lookups, messages to the people found, company searches, sponsor registers, company research, what people say about companies, people at companies, a resume you import, backups). The web app only queues runs in the database; this program
 * takes them in order, does them and writes the results back. See loop.ts.
 */
import { getDb } from "@/db/client";
import { resumeInterrupted } from "@/db/runs";
import { holdData } from "@/data/lock";
import { addHandler } from "./add";
import { backupHandler } from "./backup";
import { checkHandler } from "./check";
import { collectHandler } from "./collect";
import { companiesHandler, registerHandler } from "./companies";
import { opinionsHandler } from "./opinions";
import { peopleHandler } from "./people";
import { researchHandler } from "./research";
import { resumeHandler } from "./resume";
import { contactHandler } from "./contact";
import { emailFindHandler, emailReadHandler } from "./email";
import { draftHandler } from "./draft";
import { fillHandler } from "./fill";
import { fitHandler } from "./fit";
import { fixHandler, reviseHandler } from "./fix";
import { freshnessHandler } from "./freshness";
import { loop, type Handler } from "./loop";
import { companyMessageHandler, messageHandler } from "./message";
import { mailHandler } from "./mail";
import { queueDue } from "./schedule";
import { withGates } from "@/setup/gates";

/** What each kind of run does. Every step adds its kinds here. */
const handlers: Record<string, Handler> = {
  collect: collectHandler(),
  check: checkHandler(),
  fit: fitHandler(),
  freshness: freshnessHandler(),
  draft: draftHandler(),
  add: addHandler(),
  fill: fillHandler(),
  mail: mailHandler(),
  fix: fixHandler(),
  revise: reviseHandler(),
  contact: contactHandler(),
  "email-find": emailFindHandler(),
  "email-read": emailReadHandler(),
  message: messageHandler(),
  companies: companiesHandler(),
  register: registerHandler(),
  research: researchHandler(),
  opinions: opinionsHandler(),
  people: peopleHandler(),
  "company-message": companyMessageHandler(),
  resume: resumeHandler(),
  backup: backupHandler(),
};

// Held until this program ends, so the desktop and browser versions never work on the same data at once.
if (!process.env.JOB_HUNT_DB) {
  try {
    holdData();
  } catch (err) {
    console.error(`[worker] stopped: ${(err as Error).message}`);
    process.exit(3);
  }
}
const db = getDb();
const resumed = resumeInterrupted(db);
console.log(`[worker] started${resumed ? `, carrying on ${resumed} interrupted run${resumed === 1 ? "" : "s"}` : ""}`);
void loop(db, withGates(handlers), () => queueDue(db));
