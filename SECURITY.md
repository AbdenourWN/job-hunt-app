# Security

## Reporting a problem

Please don't open a public issue for a security problem. On GitHub, open the repository's **Security** tab and press
**Report a vulnerability**: only the maintainer sees it. Say what you did, what happened and which version (the commit)
you used. Leave out your own CV, keys and database.

This is a spare-time project, so there is no promised reply time. Only the latest version gets fixes.

## How the app protects you

- **It answers only on your computer.** It listens on 127.0.0.1 and refuses requests made under any other address, so
  a web page can't reach it by pointing its own name at your computer.
- **The AI has no tools (except with Codex and Antigravity, below).** It gets text and returns text. It can't open files, run commands or press buttons. When
  you look for people or for what is said about a company, Claude may also search the web, and nothing else.
- **Postings, web pages and emails are treated as data.** The AI is told to ignore instructions inside them, and code
  checks its answers. That lowers the risk of a page tricking the AI but can't remove it, which is one more reason to
  read what it writes.
- **Nothing goes out without you.** You submit every form and send every email yourself.
- **Installing runs no package scripts** (`ignore-scripts` in `.npmrc`).

## What it doesn't protect against

- **It has no password.** Anyone or any program using your account on this computer can open it and read `data/` and
  `private/`. Nothing in them is encrypted, keys and the email app password included.
- **Codex may be able to read files.** The app runs it in an empty folder, in read-only mode, and asks it to switch off
  its command tool. That last part follows Codex's documentation and hasn't been tested against a live Codex, so a
  posting written to trick it might still make it read a file. If that worries you, choose another AI.
- **Antigravity may be able to read files too.** The app runs it in an empty folder and denies it every kind of action its
  documentation lists: reading and writing files, commands, web pages and connected tools. That hasn't been tested against
  a live Antigravity either.
- **It isn't made to be on a network.** Don't put it on a server, forward its port or run it behind a proxy.
- **The apply browser can be controlled by other programs on your computer while it is open.** That is how the app fills
  forms. Use that window for applications, not for banking or everyday browsing.

## Known warnings

`npm audit` lists open warnings in the HTML parser the app uses, with no compatible fix yet. The app limits the size and
depth of the pages it parses to reduce the risk.
