# Using the app

Where these pages say Claude, they mean the AI you picked in Settings → AI. Only the two web searches (finding people, and what
people say about a company) need Claude itself.

## The screens

- **Inbox** (`/`): the jobs in play, best first, in three tabs: scored 70 or more, below, not scored yet.
  **Collect now**, filters ("In the last collect" shows only the newest batch), and each row's menu (open, draft,
  drop with a reason). Tick jobs (a page or a whole tab at once, across tabs and pages) and **Draft N jobs**: it
  asks first with the cost and time at your recent average, then drafts them one after another, best score first,
  paced by the daily cap and your Claude limit.
- **Add a job** (`/add`): paste a job's link and the app reads it, runs the free checks, asks the fit check
  and drafts it, all on that page (about $0.07). LinkedIn links are read from LinkedIn's public page,
  Greenhouse and SmartRecruiters from their public job APIs, other sites from the job data their pages
  carry for search engines. When a page can't be read you paste the text. A job you add is kept: the checks
  flag it but never drop it, and the draft waits for you when one would have.
- **A job** (`/jobs/12`): the fit check, every free check with the words that triggered it, the posting,
  its drafts and details. Draft it (again), drop or restore it.
- **Review** (`/review`): the drafts to read, best first, and the ones you sent. A draft (`/review/11`) shows
  what its checks found, the CV and the letter (drawn as images; Open shows the PDF),
  the letter and the answers with Copy buttons, and Claude's CV choices. "Sent it myself" moves it to Sent (a job you applied to without a draft has the same button on its own page);
  it never marks the job applied.
- **Applications** (`/applications`): every job you sent, with where it stands: Sent, Heard back, Interview,
  Offer or Rejected, and "No reply for 3+ weeks" when nothing happened. A sent job's page (and its draft's)
  has an **Application** panel: its steps, and a form to move it along or add a note, with a day if it has one
  (an interview's). Only you move them; the app never marks an application "applied" by itself.
  **What gets replies** (`/applications/results`) compares them by how the CV was made (tailored, your CV's lines, no
  draft) and by fit score. Rates count only applications sent 3 weeks ago or more, each with the range it likely falls
  in, and a difference is only called one when luck is an unlikely explanation. It's free: no AI.
- **Companies** (`/companies`): companies to approach without waiting for a posting, in any country. **Write to these
  next** lists the best 5 with the next step for each. See [Finding companies](#finding-companies).
- **Dropped** (`/dropped`): every job kept out of the Inbox, with why, who dropped it (the free checks, the fit
  check, you, the duplicate check) and the words that did it. Filters by who and why; Restore brings one back.
  **Delete selected** and **Delete all** remove jobs for good, after asking: a collect doesn't bring them back, and
  their draft folders go to the Recycle Bin (the Trash on Linux).
- **Activity** (`/activity`): today's Claude usage against the cap, the cost per day by purpose (chart or
  table), each run with what it did, and each Claude request with its tokens, time and cost.
- **Notifications** (`/notifications`): what's new, each with where to act on it, and desktop pop-ups. See [Notifications](#notifications).
- **Settings** (`/settings`): Automatic (a switch for each task the app may start by itself), AI (Claude Code, Codex, Antigravity,
  or an AI you add such as Claude or OpenAI by API key, OpenRouter, Gemini, Ollama or LM Studio; which one answers each kind of request, with a
  Test button; the daily cap), Search
  (your **location lists** and focus countries, the days, the LinkedIn pages, the sites to skip, and [What you want](#what-you-want)), your saved answers (edit, add, remove), and Profile: an editor
  for your profile (sections the AI reads with every fit check and draft), one for every part of your CV, and one for
  your **detailed resume** (see [A CV written for each job](drafts.md#a-cv-written-for-each-job)). Each
  save is checked first, and the old file is kept in `private/history/`. Under your jobs it says when a date has no
  month or the dates are written in several ways, since tracking systems count your experience from them. The files stay in `private/`. **Import from
  a resume** reads a PDF, Word (.docx), .tex or text file on this computer (or pasted text); one AI request turns it
  into a draft that uses only what the resume says, with a list of what it doesn't say. Where
  it differs from what you have, you pick: yours, the resume's, or yours with what's new. One button then saves your
  profile and your CV (or your detailed resume) together.
  **Replay the tour**, at the top, shows what each page does again, with examples.
- Every list that grows has pages: 25 rows a page unless you pick 10, 50 or 100, remembered for each list. The
  page, the rows per page and the open tab are in the address, so reloading and Back keep them.
- Every list has filters and starts newest first (jobs by when the app found them). A click on a table's header
  sorts by that column and a second click turns it round; your last sort is remembered for each list.
- Every list remembers where you left it, in this browser: the menu, the back links and the Inbox tiles open it with
  the same filters, search, tab, page and scroll position. **Clear filters** starts it over.
- A panel in the bottom corner shows the work going on, with a Stop button; pages refresh when it ends.
- The menu shows today's Claude usage against the daily cap.

The worker can also work by itself while the app runs, nights included. Each automatic task has its own switch in
**Settings → Automatic**, and all are off until you switch one on: the timed collect, Gmail check and freshness check,
and the work that follows other work (the fit check after a collect, drafts after a fit check, research after a
company search, what people say after research). The daily cap holds for all of it. After time away each timed task
runs as soon as the worker starts.

## What you want

Settings → Search → **What you want** holds your field, job titles, levels, one line about your experience, the
country you live in, whether you need a visa sponsored, and the languages you speak. **Suggest from my resume** asks
the AI to fill it in from your profile and CV (one request); you change what you like, then save. The app writes the searches from it:
LinkedIn's keywords, which you can also write yourself, and freehire's searches.

The same answers steer everything after. The free checks drop a job for its level only when it isn't one of yours, for
its language only when you don't speak it, and for sponsorship only when you need it. The fit check, the drafts, the
company research and the messages all work from your field.

**Write in the posting's language** is there when you can work in German, Dutch, French, Spanish, Italian, Portuguese,
Swedish, Danish, Norwegian, Finnish or Polish. A job posted in one of those then gets its letter, answers and messages
in it, and a form's question is answered in the language it is asked in. Everything else is in English, and so are the
messages to companies you haven't applied to. Your CV stays in the language you wrote it. The check for overused words
knows English only, so read a text in another language more closely.

## Location lists

Settings → Search holds your location lists: as many as you like, each a name and its places (countries, cities
that count without the rest of their country, and whether remote jobs count). Switch on the lists a collect
should use: LinkedIn searches each of their places (a few per collect, in turn), freehire runs its searches with
their countries and cities (its remote searches only when a list counts remote jobs), and the place check keeps
only jobs in those places. Lists that are off wait unchanged. Jobs already checked aren't checked again
(`npm run jobs:recheck` does that). The fit check still reads your places in `private/profile.md`.

**LinkedIn is off for a new install.** Its terms don't allow software that reads its pages automatically, so the switch
(Settings → Search, **Search LinkedIn too**) comes with that warning and the decision is yours. While it's off, collects
use freehire only, and the checks and the freshness check don't open LinkedIn either; a LinkedIn link you add yourself
is still read, once.

A star makes a country a **focus**. Every collect searches it on its
own and deeper instead of waiting for its turn: each freehire search runs once per focus country, reading all its
pages (100 jobs each), and with "also jobs that state no level" on it brings the jobs freehire gives no level
too; LinkedIn reads up to 5 pages per focus country (10 jobs each, newest first) and stops
sooner at the last page or after two pages in a row with nothing new. The other places share one freehire search
and take turns on LinkedIn. freehire leaves out postings in languages you don't speak, so its pages hold only
jobs that can pass.

Automatic drafts take focus countries first as well, so the day's allowance goes to them, and the best score leads
within each group: a job in one focus country among others counts, and one below the draft score still waits. Jobs
you draft yourself go in the order you'd expect, best score first.

**Sites to skip** (Settings → Search, WhatJobs to begin with): collects never save a job whose link is on one of
them, and freehire leaves them out. Saving the list, and each collect, drops the jobs you have from them unless you
drafted, sent, restored or added them yourself; Restore brings one back.

Drafts you ask for yourself (Draft this, a pasted link) don't use up the 5 a day made automatically.
Restoring a job keeps it: neither the free checks, the fit check nor the duplicate check drop it again.

## Notifications

**Notifications** (`/notifications`, under Settings in the menu, with the unread count) lists what is new, newest
first; each one opens the page where it happened and counts as read: a finished draft or a Gmail reply opens its job,
a filled form its draft. New ones also pop up inside the app, top right, on any page. The worker writes them: a
collect's new jobs (with your focus countries), jobs that scored at the draft score or more, each draft as it is
ready, each Gmail email about an application, a filled form, and problems: a run that failed, LinkedIn asking the app to stop, and work waiting for the
daily cap or your Claude limit. What repeats says so once: LinkedIn and a failing Gmail check once a day. The free
checks write none.

A **bell** floats at the top left on every page, beside the logo, with the unread count: it opens your latest eight.
The page has search, filters (what about, read or not) and pages.

**Desktop pop-ups** (switch on the Notifications page, per browser; the browser asks once) show each new one outside
the page within about 15 seconds (3 while work goes on), while an app tab is open, in the background too. More than
three at once become one pop-up. What came while no tab was open pops up when you next open the app. Blocked by mistake? Allow Notifications
in the site settings left of the address, then reload.

## Finding companies

Open **Find new companies** on the Companies page. Pick the countries (all of your location list, focus countries first,
or any single one), the sizes you want, and the sectors to prefer or leave out. Then pick how to search:

| Way | What it adds | Cost |
| --- | --- | --- |
| Your jobs only | The employers of the jobs you collected, best scores first | Free |
| Quick search | Those, then employers the AI knows | One AI request |
| Web search | Those, then what a web search finds, including companies too new for the AI to know | One web search, Claude only |
| Sponsor register | Those, then names from the Dutch or UK register of visa sponsors | One AI request. Shown when you may need a visa |

The button shows what a search costs. A company the AI names is added only when its website loads and names it. That
proves the company exists, not that everything the AI says about it is right.

**Research** first reads each company's site and job board, which is free. It pays the AI only for companies whose pages
show a sign of your field, or that you have a job from. The others get "No sign of your field", and **Research it** on
their page researches them anyway. The Netherlands and the UK publish who can sponsor visas, so companies there are
matched with those lists. Elsewhere the app looks for words about visas and moving on the company's own site.
