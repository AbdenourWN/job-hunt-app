# Setup

## Run it

```bash
./start.sh
```

In a terminal on macOS and Linux, or Git Bash on Windows. On Windows you can also double-click `start.cmd`, which runs
the same script and takes the same options. It checks for Node.js 22 or newer (and says how to get it),
installs the packages, creates `data/` and `private/`, prepares the database, checks for an AI, builds the fast
version when the code changed, starts the app and opens it in your browser. Every step is safe to run again: it only
does what isn't done yet, and when the app already runs it just opens it. Ctrl+C stops it.

| Option | What it does |
|---|---|
| `--dev` | The development version: pages reload as the code changes (the same as `npm run dev`) |
| `--port 3100` | Another port, when 3000 is taken |
| `--no-open` | Don't open the browser |
| `--rebuild` | Build the fast version again even if nothing changed |

The build's log is kept in `data/last-build.log`.

It starts two programs together:

- **web**: the screens, at http://127.0.0.1:3000
- **worker**: the background program that does the long work (collecting, checks, the fit check, drafts)

They share one SQLite database in `data/`. The web app writes requests there, the worker picks
them up and writes back progress and results. Restarting the screens never stops the work.

## Set it up

The first start opens the setup guide (`/setup`). The other pages stay locked until its required steps work:

| Step | | What it does |
|---|---|---|
| Welcome | required | How the app works |
| Your AI | required | Claude Code, Codex, or an AI you add; it must answer a test |
| You | required | Your profile and CV: import your resume, or fill them in |
| Where | required | Countries, cities, remote |
| What you want | required | Your field, job titles, level, languages and visa needs; the AI can suggest them from your resume |
| Apply browser | optional | Filling forms, and finding email addresses |
| Email | optional | Reading replies in Gmail, and sending emails |
| PDF tools | optional | The CV and cover letter files (`pdflatex`, `pdftotext`, `pdftoppm`) |
| Automatic | optional | What the app may start by itself |

Each optional step has a guide for what you do outside the app, and says what stays closed if you skip it. The app
checks what really works rather than what you ticked. Where something is missing, the feature's button turns into a
lock that names the step and opens it, and work that needs it doesn't start, automatic tasks included. **Setup** in the
menu shows how many features are closed and brings you back to the guide at any time.

## Which AI, and how you sign in

Settings → AI holds the AIs you use. You can pick a different one for each kind of request.

| AI | How it signs in | Who bills you |
|---|---|---|
| Claude Code | The `claude` program on your computer, with your own login or an API key | Anthropic |
| Codex | The `codex` program on your computer, with your own login or an API key | OpenAI |
| Claude API, OpenAI API | A key you paste in Settings, with no program to install | Anthropic or OpenAI, for each request |
| OpenRouter, Gemini | A key you paste in Settings | That company |
| Ollama, LM Studio | Nothing: the model runs on your computer | Nobody |

**Claude with an API key, or with a subscription?** Anthropic's
[rules for Claude Code](https://code.claude.com/docs/en/legal-and-compliance) say developers building products on Claude
"should use API key authentication", and that the limits of the Pro and Max plans "assume ordinary, individual usage".
The same page lets you sign in to the unmodified Claude Code program with your own subscription, which is how this app
finds it: it starts your `claude`, and never sees, stores or passes on your login. But the page also says developers may
not "route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users", and it doesn't say
whether an app you run yourself counts. An API key is the clear choice. If you use a subscription, read that page and
decide for yourself.

A subscription may also stop working here: Anthropic
[plans to make "bare mode" the default](https://code.claude.com/docs/en/headless) for programs that start Claude Code,
and bare mode takes an API key, not a subscription login.

To pay by use instead of a subscription, press **Add an AI** in Settings → AI, pick **Claude API** and paste a key from
[platform.claude.com](https://platform.claude.com/settings/keys). Then choose it for each kind of request. The app talks
to Anthropic directly, so you don't need the `claude` program, and it can still search the web ($10 per 1,000 searches
on top of the tokens, as of December 2026).

To keep the `claude` program and pay by use, run `claude`, type `/login` and choose the Anthropic Console account. Or set
`ANTHROPIC_API_KEY` before you start the app: Claude Code then uses the key even when you're also signed in to a plan.

The daily cap in Settings → AI limits what the app spends in a day, by the prices the AI reports. Claude's and OpenAI's own
APIs report none, so the app works them out from the price lists of 25 December 2026: their sites show what you really
paid. Gemini, Codex and local models have no price here, so the cap can't count them.

## PDF tools

Drafts need three programs to make and show the CV and letter: `pdflatex`, `pdftotext` and `pdftoppm`.

| System | How to get them |
|---|---|
| Windows | [MiKTeX](https://miktex.org/download) has `pdflatex` and `pdftoppm`; Git for Windows has `pdftotext` |
| macOS | `brew install --cask mactex-no-gui && brew install poppler` |
| Linux | Your package manager: `texlive-latex-extra` (or `texlive`) and `poppler-utils` |
