# Development

## From the terminal

With `npm run dev` running:

- `npm run queue -- collect` collects jobs; the free checks follow, and the fit check and drafts when they are switched
  on. It shows the progress.
- `npm run queue -- draft` drafts the best scored jobs now, focus countries first (score 70 or more, up to 5 a day);
  `npm run queue -- draft 12 40` drafts jobs 12 and 40 whatever their score.
- `npm run jobs:report` shows jobs per stage, why jobs were dropped, the best scored, the drafts with
  what their checks found, and samples.
- `npm run jobs:recheck` runs the free checks again after the rules change.
- `npm run profile:check` checks `private/profile.md` and `private/cv.json` after you edit them by hand.

## Database

- The tables are in `src/db/schema.ts`. After changing them, `npm run db:generate` writes the
  next SQL file in `drizzle/` (these files go in git).
- `npm run dev` applies new SQL files before it starts the two programs. Data is never wiped.
- `npm test` runs the tests, each on a throwaway in-memory database.

## Folders

| Folder | What is in it |
|---|---|
| `src/app/` | the screens, one folder per page, and the code behind their buttons |
| `src/components/` | UI pieces: shadcn components and our own |
| `src/db/` | the tables and the database connection, used by both programs |
| `src/worker/` | the worker loop and one file per stage |
| `src/sources/` | one file per job site, and `web.ts` for a link you paste |
| `src/ai/`, `src/claude/` | the only places that talk to an AI: the providers, and Claude Code |
| `src/setup/` | the setup guide's steps, what works, and what is closed |
| `src/search/`, `src/candidate/` | "What you want", the searches written from it, and the words prompts and checks use |
| `src/checks/`, `src/fit/`, `src/draft/` | the free checks, the fit check, and drafting (the CV, the letter, their checks) |
| `src/apply/` | the apply browser and filling forms |
| `src/mail/` | reading Gmail and sending email |
| `src/contacts/`, `src/companies/` | people and messages, and the companies you track |
| `src/lib/` | small shared helpers |
| `data/` | the database and the drafts' files (not in git) |
| `private/` | your profile and CV lines (not in git) |

## Before you send a change

- `npm run typecheck`, `npm run lint` and `npm test` must pass.
- GitHub runs the same checks, builds the app and starts it from a fresh copy (`.github/workflows/checks.yml`): on
  Linux, Windows and macOS, or on Linux only for a push while the repository is private. **Run workflow** on the
  Actions page runs all three. `npm run smoke` is that start; it runs only in a copy without a database.
- Tests that need a browser or LaTeX skip themselves where there is none.
- Tests use invented people and companies only. Never put real personal data in the repo.
- `JOB_HUNT_DB`, `JOB_HUNT_PRIVATE` and `JOB_HUNT_DRAFTS` point the app at another database and other folders, so you
  can try things without touching your own.
- `./start.sh` switches off Next.js's usage statistics. With `npm run dev`, run `npx next telemetry disable` once.
