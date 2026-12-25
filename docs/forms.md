# Filling application forms

Where these pages say Claude, they mean the AI you picked in Settings → AI. Only the two web searches (finding people, and what
people say about a company) need Claude itself.

A draft's **Apply** panel (in Review and on Add a job) fills the job's form in the **apply browser**: a second
window of a Chromium-based browser (your default one, or the one picked in Settings → Browser: Brave, Chrome, Edge,
Vivaldi, Opera or Chromium) with its own profile in `data/` (Brave's is `data/apply-browser`, the others'
`data/apply-browser-<name>`), apart from your everyday browsing, reached on a 127.0.0.1 port the browser picks as it
starts (a fixed one can land in a block Windows reserves after a reboot). Firefox and Safari can't fill forms here:
the app drives the browser through Chromium's debugging port. `JOB_HUNT_BROWSER` (a program's path) overrides the
choice.
The app connects to it only while a fill runs, and lets go when the fill ends, however it ends. That connection
covers every tab, so the rest of the time your LinkedIn tabs have nothing of the app's attached to them.
**Open and fill the form** opens the form (Lever's `/apply`, Ashby's `/application`, otherwise the posting) in a
new tab; **Fill the page I'm on** fills the tab you're looking at (the next page of a form, or a company form
you clicked through to from LinkedIn). In Review, tick several drafts and press **Open and fill N forms**: the
worker fills them one after another, each in a tab of its own, leaves LinkedIn jobs to you, and each draft's row
shows how its form went.

The worker reads every field, fills what your saved answers and `cv.json` cover and the draft's PDFs and
letter, asks Claude once (no tools) about the questions left, types it all in, checks what stuck and outlines
each field: **green** from your files or saved answers, **amber** written by Claude (read it; "Save to my
answers" keeps it), **red** left for you (consents, diversity questions, records, ID numbers, passwords,
salary without a saved answer, anything the page didn't take). It never clicks a button or a link and never
presses Enter: you read the form and press Submit yourself. A sign-in page is left alone (sign in yourself),
and a CAPTCHA is yours to solve.

A LinkedIn job goes in two steps: **Open the posting** opens it in the apply browser and fills nothing; you press
Apply there and follow it to the company's form; then **Fill the page I'm on** fills that form. LinkedIn's own Easy
Apply stays yours, and several LinkedIn jobs can't be filled at once, since each needs you to get to its form.
