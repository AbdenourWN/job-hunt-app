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
| `src/setup/` | the five setup steps and how each is saved, what works, what is closed, and where the tour is |
| `src/components/tour/` | the tour: its stops and their words, the example pages, the spotlight, and the set-up dialogs |
| `src/search/`, `src/candidate/` | "What you want", the searches written from it, and the words prompts and checks use |
| `src/checks/`, `src/fit/`, `src/draft/` | the free checks, the fit check, and drafting (the CV, the letter, their checks) |
| `src/apply/` | the apply browser and filling forms |
| `src/mail/` | reading Gmail and sending email |
| `src/contacts/`, `src/companies/` | people and messages, and the companies you track |
| `src/data/` | where your data is: the lock, backups, and bringing it into the desktop version |
| `src/lib/` | small shared helpers |
| `data/` | the database and the drafts' files (not in git) |
| `private/` | your profile and CV lines (not in git) |

## The desktop program

In `desktop/`, with its own packages (`npm ci` there once). It runs the same screens and worker inside Electron.

- `node desktop/build.mjs` builds what goes in it (`desktop/out/`), and `npm run dist` in `desktop/` makes the installer too
  (`desktop/dist/`).
- `node desktop/smoke.mjs` opens it hidden, on invented data in a temporary folder, and tries everything.
- `node desktop/test-installer.mjs <setup.exe>` installs, updates and uninstalls in a throwaway folder and checks that
  nothing else is touched. Run it before you give anyone an installer. Where Job Hunt is installed, test a twin under
  another name: `npm run dist:twin`, then give the test its installer and `"Job Hunt Test"`. Build the real one again after.
  The twin also updates itself to a next version, served by the test in place of GitHub.
- `node desktop/test-pages.mjs <twin's setup.exe> [folder]` clicks through every page of the installer and the uninstaller,
  on a desktop no screen shows, with invented data. It checks what each choice deletes, and saves pictures of the pages.
  The pages are in `desktop/installer.nsh`, and what the uninstaller does with your data is in `src/data/remove.ts`.
- `.github/workflows/desktop.yml` does all of this on GitHub, for Windows and Linux. A version tag also makes a draft
  release with the files, and the notes from `CHANGELOG.md`.
- `desktop/update.cjs` looks for new versions on the public repository's Releases page. A release needs the tag `v<version>`
  and, from `desktop/dist/`, the installer, its `.blockmap` (so an update downloads only what changed) and `latest.yml`.

## The logo

`npx tsx scripts/make-icons.ts` draws it and makes every icon file: the app's pages, the browser tab, the pop-ups and the
desktop program. Change the drawing there, not the files.

## Before you send a change

- `npm run typecheck`, `npm run lint` and `npm test` must pass.
- GitHub runs the same checks, builds the app and starts it from a fresh copy (`.github/workflows/checks.yml`): on
  Linux and Windows, or on Linux only for a push while the repository is private. **Run workflow** on the
  Actions page runs both. `npm run smoke` is that start; it runs only in a copy without a database.
- Tests that need a browser or the PDF maker (`npm run get-tectonic`) skip themselves where there is none.
- Tests use invented people and companies only. Never put real personal data in the repo.
- `JOB_HUNT_DB`, `JOB_HUNT_PRIVATE` and `JOB_HUNT_DRAFTS` point the app at another database and other folders, so you
  can try things without touching your own.
- `JOB_HUNT_HOME` moves both folders at once. Set it when you try things with setup finished, and set the backup's folder too:
  backups go to your real Documents otherwise.
- While the tour runs, `npm run dev` says that the page "was dropped from rendering". That's on purpose: the example pages
  take its place, so nothing on the real page can be pressed during the tour.
- `./start.sh` switches off Next.js's usage statistics. With `npm run dev`, run `npx next telemetry disable` once.
