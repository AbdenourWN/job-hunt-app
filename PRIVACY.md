# Privacy

The app runs on your computer. It has no account, no server of its own and no tracking, and its author receives nothing
from it. But some features send your data to other services, the AI above all. This page says which and what.

## What is kept on your computer

| Where | What |
|---|---|
| `private/` | Your profile, your CV, your detailed resume, older versions of each, and your Google client file if you use Gmail |
| `Job Hunt App Backup Data`, in your Documents | The newest 7 backups: the database (with your API keys and email app password), your profile and CV, and the drafts' files. Settings → Your data changes the folder or switches them off |
| `data/` | The database, the CV and letter files, and the apply browser's profile |

The database holds the jobs, your drafts, your saved answers, the text of any resume you imported, the people you found,
the emails you sent from the app, and for each email the Gmail check looked at, its sender,
subject, date and a one-line summary. An email's own text is not kept.

It also holds any **secrets** you gave the app: AI keys, your email app password and the Gmail connection. They are **not
encrypted**, and neither is anything else in these two folders. The apply browser's profile keeps you signed in to the
sites you signed in to there. Treat both folders like a password file: don't share them, and don't put them in a synced
or public folder. Git ignores both.

## What is sent, and to whom

| When | To | What |
|---|---|---|
| Scoring, drafting, fixing, writing messages, filling forms | The AI you chose | Your profile and CV (or detailed resume), the job posting, and for forms the questions and your saved answers |
| Importing a resume | The AI you chose | The text of the resume, contact details included |
| Checking Gmail | Google | Searches for mail that names companies you applied to, with read-only access |
| | The AI you chose | The sender, subject, date and first 1,500 characters of the emails that match |
| Finding companies | The AI you chose, or Claude for a web search | Your field, level, background and visa need, the countries, sizes and sectors you picked, and the companies you already have there |
| Finding companies | The websites of the companies the AI names | Ordinary requests for public pages |
| Researching a company | The AI you chose | Your profile, and what the company's own pages say |
| Finding people, or what people say about a company | Claude, which searches the web | The company, the job if there is one, your field and level. Not your CV or name |
| Researching a company or finding people | The company's website, GitHub | Ordinary requests for public pages and data |
| Collecting jobs | freehire, and LinkedIn if you switched it on | Your search words and places |
| Adding a job by its link, or checking it is still open | That job's site | A request for the page |
| Finding an email address | Mailmeteor, in the apply browser | The person's name and their company. You press the button |
| Filling a form | The site with the form | What gets typed into it, CV and letter included. Some sites keep a form before you submit it |
| Sending an email | Your mail provider | The email and its attachment |
| Looking up visa sponsors | The Dutch and UK governments' sites | A download of the public list. Nothing about you |
| Looking for a new version (desktop version, once a day; Settings → Updates switches it off) | GitHub | A request for the newest version's details, and its download if you say yes. Nothing about you |
| Installing and building | npm, Google Fonts | Downloads. Nothing about you |

These services see your internet address, as any website does. `./start.sh` switches off the usage statistics that
Next.js, the framework the app is built on, otherwise sends to its maker.

## What the AI company does with it

That depends on the company and your account, so read its terms. For Claude Code, as of December 2026
([Anthropic's page](https://code.claude.com/docs/en/data-usage)):

- With a personal plan (Free, Pro, Max), a setting in your account decides whether your data may train future models. It
  is kept for 5 years if you allow that and 30 days if you don't. Check it at
  [claude.ai/settings/data-privacy-controls](https://claude.ai/settings/data-privacy-controls).
- With an API key, it isn't used for training unless you opt in, and it is normally kept for 30 days.

For Gemini through Antigravity, as of December 2026 ([Google's page](https://antigravity.google/docs/faq)):

- While **Enable Telemetry** is on, Google may use what you send and the answers to improve Antigravity and its models. To
  switch it off, run `agy` in a terminal, type `/config` and turn it off. The choice is saved with your Google account.
- Antigravity also keeps each request as a conversation on your computer, outside this app's folders. Deleting the app's
  data doesn't delete those.

To keep it all on your computer, use a local model through Ollama or LM Studio. The two web searches (finding people, and
what people say about a company) need Claude.

## Other people's data

The app can store names, roles and work email addresses of people at companies. You are responsible for how you use them.
Write only to people it makes sense to write to, and stop if they ask. Rejecting an application deletes the people found
for it.

## Deleting everything

1. Stop the app and delete `data/` and `private/` (Settings → Your data shows where they are).
   The desktop version keeps them in `%APPDATA%\Job Hunt` (`~/.config/Job Hunt` on Linux). On Windows its uninstaller can
   delete them: tick everything. They go to the Recycle Bin, so empty it after. Saved keys are erased at once.
   Then delete your backups folder, which the uninstaller never touches. Backups the app made have your saved keys in them,
   except the last one the uninstaller makes.
2. If you connected Gmail, remove the app at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
3. Delete the email app password at your mail provider, and any AI keys you made for this app.

What a service already received is deleted under that service's own rules.
