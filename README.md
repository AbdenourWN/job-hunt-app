# Job Hunt

An app that runs on your own computer and helps you look for a job, in any field and at any level. It finds openings,
scores them against your profile, writes a CV and cover letter for each, fills in the application form and keeps track
of the answers. You read everything first: it never submits a form or sends an email by itself.

![The Inbox: jobs with their fit scores, places and gaps](docs/images/inbox.png)

*The pictures here show an invented person and invented companies.*

## Start

You need [Node.js](https://nodejs.org) 22 or newer, [Git](https://git-scm.com), and one AI: Claude Code, Codex,
Claude or OpenAI by API key, OpenRouter, Gemini, or a model on your own computer (Ollama, LM Studio).

```bash
git clone https://github.com/AbdenourWN/job-hunt-app.git
cd job-hunt-app
./start.sh
```

On Windows, double-click `start.cmd` instead, or run `./start.sh` in Git Bash. The first start installs and builds the
app, which takes a few minutes, then opens a setup guide in your browser. Import your resume there, say what jobs you
want and where, and you're ready. Ctrl+C stops the app.

## What it does

- **Finds jobs** from freehire, from links you paste, and from LinkedIn if you switch that on.
- **Drops what can't work**, such as the wrong country, level or language, and shows you the words that decided it.
- **Scores the rest** against your profile, with its reasons.
- **Drafts a CV and a cover letter** for each job, from your own lines or [written for the job](docs/drafts.md#a-cv-written-for-each-job)
  from a longer resume. Code checks the drafts for numbers and skills your files don't back up.
- **Fills application forms** in a browser window you can watch. You check each field and press Submit.
- **Tracks your applications**, with replies found in Gmail if you connect it, and compares what gets answers.
- **Helps you write to people** at a company, and sends the email when you press Send.

Filling forms, Gmail, sending email and PDF files are optional. Each has a guide in the app, and what you skip stays
closed.

![A draft in Review: what the checks found, the form buttons, the CV and the letter](docs/images/review.png)

## Before you use it

- **Read what it writes.** The checks catch many mistakes, but an AI can still get your story wrong, and the
  application carries your name.
- **The AI can cost money.** The app shows what each request cost and stops at a daily cap you set. If you use Claude,
  read [how to sign in](docs/setup.md#which-ai-and-how-you-sign-in): Anthropic asks apps to use an API key.
- **LinkedIn's terms don't allow automated reading of its pages.** That's why it's off until you switch it on.
- **Your data stays on your computer, except what you ask the AI and other services to handle.**
  [PRIVACY.md](PRIVACY.md) lists what goes where.

## More

| Page | What's in it |
|---|---|
| [Setup](docs/setup.md) | Start options, the setup steps, choosing an AI, PDF tools |
| [Using the app](docs/using.md) | Every screen, what you want, places, notifications |
| [Drafts](docs/drafts.md) | How CVs and letters are written, checked and fixed |
| [Filling application forms](docs/forms.md) | What it fills, and what it leaves to you |
| [Gmail, people and email](docs/email-and-people.md) | Reading replies, finding contacts, sending |
| [Development](docs/development.md) | Commands, database, folders, tests |
| [Privacy](PRIVACY.md) and [security](SECURITY.md) | What is stored and sent, and how to report a problem |

## Licence

[MIT](LICENSE). Not affiliated with LinkedIn, Anthropic or any other company named here.
