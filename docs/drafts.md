# Drafts

Where these pages say Claude, they mean the AI you picked in Settings → AI. Only the two web searches (finding people, and what
people say about a company) need Claude itself.

The line under your name on the CV and the letter names the job you're applying for, since recruiters search their
system by job title: "Software Engineer | AI & Backend" becomes "Backend Developer | AI & Backend". The title has to
be the posting's, and one that claims a level you aren't after or a technology your CV lacks isn't used: your own
headline stays, with a flag that says why. The titles of your past jobs never change.

Each draft is one Claude request for one job. It reads up to 15 terms the posting asks for, the required ones first,
spelled as the posting spells them. Claude chooses from `private/cv.json` (a summary, which
lines to show, the order of the skills inside each group) and writes the cover letter and up to 3 form
answers. The code builds the CV from your exact words in your design, cuts a line if it runs over one
page, and runs free checks: banned words and punctuation, numbers in none of your files or the posting,
skills the letter names that none of your job or project lines show you used, the letter's length, and
how a tracking system reads the CV's PDF. The checks flag; they don't rewrite.

## A CV written for each job

By default a draft chooses lines from your CV and never changes a word. The other way is **Tailored**: you keep a
long resume with everything you've done, and each draft gets a new one-page CV written from it for that job.

1. In Settings → Profile → **Detailed resume**, press **Start from my CV**, or import a long resume and choose "My
   detailed resume". Add every job, project, tool, number and result, and save. It's `private/cv-detailed.json`; your
   CV isn't touched, and your name, headline and contact details come from it.
2. Switch on **Write a CV for each job** on the same tab. A draft's page can also draft again the other way, whatever
   the switch says.

The AI writes the summary, picks the skills and projects that matter, and shortens, joins or reorders your lines. Each
line names the lines of your resume it came from, and the code compares them: a number, tool, name, result or bigger
role that your lines don't state gets the rewrite thrown out, and your own words are used. Your jobs, companies, dates
and education are never rewritten, and every job stays on the page with at least one line. When the CV runs over one
page, lines go first and then the least relevant project. Review shows each line beside yours: read them, because a
line can use only your words and still give the wrong idea.

## Fixing what the checks found

To fix what the checks found, press **Suggest fixes** on the draft's page. Nothing else starts it. It's one Claude
request, about the price of a draft and under the daily cap, and it changes nothing: it only makes a list.

- **Words:** a sentence rewritten to clear a writing, facts or length flag, with the words that back it, quoted
  from your CV, your profile or the posting.
- **CV lines:** a new pick of lines, where the first pick fell back on your defaults.
- **Terms:** each term the posting asks for that the CV lacks is marked as one you have under another name, with
  the words of your CV that prove it, or as a real gap. Most missing terms are real gaps, and those stay flagged.

Claude hears the code's rules up front: which lines of an entry state the same figure, which skills no job or
project line shows, and how many words the letter needs. The code still checks every suggestion and throws out any
that breaks a rule: a rewrite that adds a banned word, a number or a skill nothing backs, doesn't clear its flag or
doesn't quote its source exactly; lines that fail the rule that rejected the first pick; a term whose proof isn't
on your CV. The list shows each one with its reason, and asking again tells Claude what went wrong. A quote only
proves the words exist: whether they back the sentence is yours to read, so check where it says they came from.

Press **Decline** on any suggestion you don't want. It moves to a Declined list, where you can undo it; it's never
applied, it stays declined on later drafts, and asking again won't bring it back.

Where Claude says a flag needs no change, such as a word about the employer and not about you, press **Agree, clear
it**. The flag comes off the draft and any draft made from it, even though the checks find it again, and **Undo**
puts it back.

Tick what you want and press **Apply**. That's free, with no Claude: the app rebuilds the PDFs, runs every check
again and saves a new draft, so the old one and its files stay. What you didn't use stays listed on the new draft.
Words and lines start ticked. A term starts unticked, because it adds a claim to a CV in your name; a ticked one
goes first in its skill group on that job's CV only, and `private/cv.json` never changes. A term you do have but
your CV never shows belongs in `cv.json`, so that every draft gets it. A longer skills row can push the CV past one
page: the app then cuts a line and the new draft says which. A form you already filled keeps the old draft's words
and files until you fill it again. Fixes aren't offered on an older draft, or once a job is sent or dropped.

The PDFs and their LaTeX are in `data/drafts/<job>-<company>-<title>/`. Building them needs MiKTeX's
`pdflatex` and `pdftoppm` (TeX Live or MacTeX elsewhere) and `pdftotext` (from Git for Windows, or poppler) on the
PATH: the setup guide has the steps for each system, and so does [Setup](setup.md#pdf-tools). A new draft of the same job gets a new
folder; nothing is written over.
