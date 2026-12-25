# Gmail, people and email

Where these pages say Claude, they mean the AI you picked in Settings → AI. Only the two web searches (finding people, and what
people say about a company) need Claude itself.

## Gmail

Once you switch it on (Settings → Automatic), the worker checks Gmail by itself while the app runs, every hour to once a
day, and as soon as it starts after time away. **Check Gmail** on the Applications page checks now; either way a
check looks for replies to the applications you sent, read-only (the app asks
Google for `gmail.readonly` only, so this connection can never send, delete or change an email; sending uses an app
password, below). It searches for mail since your
first application that names a company you applied to and reads like hiring mail; code pairs each email with the
application it names, and only those emails go to Claude, once, in one request (nothing when none match). A
confirmation ("we received your application") shows the application as **Applied**: the only way it gets there. A
reply, an interview (with its day), an offer or a rejection becomes a suggestion: **Accept** makes it a step,
**Dismiss** drops it; nothing moves by itself. Each email's sender, subject, date and Claude's one-line summary are
kept, never its text.

Connecting: your Google Cloud project's "Desktop app" OAuth client goes in `private/google-oauth.json`
(`{"clientId": …, "clientSecret": …}`), then Settings → Email → **Connect Gmail** and approve read-only access on
Google's page. While the Google Cloud app is in Testing, Google ends the connection after 7 days: press Reconnect.
Revoke it any time at myaccount.google.com/permissions.

## People to write to

On an application you sent, **Find a contact** (about $0.21, 1 to 2 minutes) looks for one or two people to write
to: the recruiter, or the hiring manager or team lead (at a company of under about 200 people, a CTO or technical
founder counts). It is one of the few Claude requests that may search the web (the others find companies, people at a company, and what people say about one), and it can do nothing else: no page opening,
no files, no other tool. Claude sees search results, not pages, so what it reports is a lead. The app keeps a name
only when it finds it where Claude saw it: in the posting, or on the page Claude cited, which it opens once with a
plain request that says what it is. LinkedIn pages are never opened: someone seen only on a LinkedIn profile is kept
but marked unchecked, for you to open. When the company's own pages name no one, which is usual at large companies, the
search looks for public LinkedIn profiles as search engines show them (site:linkedin.com/in "Acme" recruiter): that
runs on Anthropic's side, so nothing reaches LinkedIn from your connection. The rest is thrown out, with why. The company's site counts as checked when
its home page names the company or links to its LinkedIn page.

Large companies rarely name recruiters outside LinkedIn, so the panel also has a LinkedIn people search that you
open yourself. A new search replaces the last one, and a rejection deletes the people found. Nothing is sent to
anyone unless you press Send.

**Find their email** on a person's card uses Mailmeteor's free finder, the way it is meant to be used: by you, one
person at a time. The app opens it in a new tab of the apply browser, types the person's name and the company's site
(or its name), and lets go of the browser; you press FIND EMAIL there, and Cloudflare's check sees you. Then **Get the
result** reads the address and Mailmeteor's status off the tab, saves them on the card and closes the tab. The app
never presses anything, never opens the finder with a search in its address (that would start one by itself) and
never touches the check: when the app's own browser tried, Cloudflare refused it as a bot, and that is the answer.
Only an address Mailmeteor marked Valid can be emailed; any other status means LinkedIn for that person. You can also
paste an address yourself, saying whether Mailmeteor marked it Valid. A new search keeps the addresses of the people
it finds again. No account, no API, no Claude request.

**Write messages** (about a draft's price) writes, in one Claude request with no tools, an email, a LinkedIn
connection note (200 characters at most) and a LinkedIn message for after they accept, for everyone on the
application. What each person hears depends on who they are: a recruiter about the application, a hiring manager
about their team, a team member gets a question about their work and is never asked for a job. A team member also gets a
referral ask, kept apart, to send only after they reply. Facts come
only from your profile, your CV and the posting, and the drafts' checks run on every text (banned words and
punctuation, numbers that are in none of your files, skills no CV line shows), with the lengths, the greeting and any
referral ask. You edit them on the card; saving runs the checks again. The note and the message you copy and send on
LinkedIn yourself. The email you can copy, or send from the app (below), and only to an address Mailmeteor verified.

## Sending email

**Settings → Email → Sending** takes your address and an app password: a password your mail provider makes for one
program, which you can revoke on its own. Gmail needs 2-Step Verification on first (myaccount.google.com/apppasswords);
iCloud Mail, Fastmail and Yahoo Mail have presets, and any other provider works with its SMTP server and port.
Outlook.com and Hotmail no longer accept app passwords, so they can't be used. **Check and save** logs in to the
server without sending anything and keeps the password only when that works, in the database (`data/`, never in
git); the screens never show it. **Send a test to myself** sends you one email.

On a person's card, **Send…** opens a dialog that shows exactly what goes out: from, to, subject and the saved text
(unsaved edits must be saved first), with the application's CV PDF to attach if you want. Nothing goes out until you
press **Send now**. The connection is TLS only, one email at a time, at most 15 a day. Each email sent is kept with
its text; a company moves to "contacted" and an application gets a note. Emailing the same person again asks first.
Gmail files these emails in your Sent folder. A Gmail check (above) also looks for replies from the people you
emailed, with no Claude request: a reply shows on their card, sends a notification and moves a company to
"replied".
