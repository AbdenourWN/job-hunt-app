/**
 * The settings' panels, shared by Settings and the setup wizard, so both show the same controls and save the same
 * way: your AIs, profile and CV, searches, places, the apply browser, email, and the automatic tasks.
 */
import Link from "next/link";
import { browserStatus, currentBrowser } from "@/apply/browser";
import { BROWSER_NAMES, defaultBrowser, findBrowsers, type ApplyBrowser } from "@/apply/browsers";
import { AiProviders, TaskAis } from "@/components/ai-settings";
import { OpenBrowserButton } from "@/components/apply-buttons";
import { AutoTasks } from "@/components/auto-tasks";
import { BackupSettings, BackUpNowButton } from "@/components/backup-settings";
import { ExternalLink, Notice, Panel, ToneBadge } from "@/components/bits";
import { BrowserPicker } from "@/components/browser-picker";
import { ConnectGmailButton, DisconnectGmailButton } from "@/components/gmail-buttons";
import { LocationListsEditor } from "@/components/location-lists";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { ResumeImport } from "@/components/profile/resume-import";
import { SenderSettings } from "@/components/sender-settings";
import { SearchHelper } from "@/components/search-helper";
import { SearchForm } from "@/components/settings-forms";
import { UpdateSwitch } from "@/components/update-settings";
import { buttonVariants } from "@/components/ui/button";
import { defaultBackupFolder, KEEP, sameDisk } from "@/data/backup";
import { backupPlaces } from "@/data/disks";
import { getDb } from "@/db/client";
import { latestImport } from "@/db/imports";
import { activeRun, getRun, lastEnded } from "@/db/runs";
import { sentToday } from "@/db/sent-emails";
import { activePlaces, AI_TASKS, AUTO_TASKS, autoOn, getSetting, type AutoTask } from "@/db/settings";
import { ago, day, megabytes } from "@/lib/format";
import { homeDir } from "@/lib/home";
import { oauthFile, readClient } from "@/mail/google";
import { editorData } from "@/profile/editor-data";
import { loadCv, loadProfile } from "@/profile/load";
import type { Feature } from "@/setup/checks";
import { closedFeatures } from "@/setup/gates";
import { linkedInPlaces } from "@/sources/locations";

/** Your AIs, and which one answers each kind of request (with a Test on each row). */
export function AiPanels() {
  const db = getDb();
  const aiProviders = getSetting(db, "aiProviders");
  const taskProviders = getSetting(db, "taskProviders");
  return (
    <>
      <Panel title="Your AIs" description="Claude Code and Codex use your plans through their programs. Add Claude or OpenAI by API key, OpenRouter, Gemini, a model on this computer or any OpenAI-style address.">
        <AiProviders providers={aiProviders.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, keyEnd: p.apiKey ? p.apiKey.slice(-4) : null }))} />
      </Panel>
      <Panel title="Who answers what" description="The AI, model and effort for each kind of request.">
        <TaskAis
          tasks={AI_TASKS.map((task) => ({ task, provider: taskProviders[task] ?? "claude", model: getSetting(db, `${task}Model`), effort: getSetting(db, `${task}Effort`) }))}
          providers={aiProviders.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, keyEnd: null }))}
        />
      </Panel>
    </>
  );
}

/** The last resume you imported, and whether it's read yet. */
function lastImportView() {
  const db = getDb();
  const last = latestImport(db);
  if (!last) return null;
  const run = last.runId ? getRun(db, last.runId) : undefined;
  const state = last.draft ? "ready" : !run || run.status === "failed" || run.status === "stopped" ? "failed" : "reading";
  return { id: last.id, source: last.source, when: ago(last.createdAt), state } as const;
}

/** Your profile and CV, each in its editor, under the resume import. `reviewBase` is where an import's review opens; `showOk` says that all is well. */
export function ProfilePanel({ reviewBase = "/settings/import/", showOk = true }: { reviewBase?: string; showOk?: boolean }) {
  const { profile, cv, detailed, problems } = editorData();
  return (
    <div className="grid gap-4">
      {problems.length ? (
        problems.map((p) => (
          <Notice key={p} tone="red">
            <span className="whitespace-pre-wrap">{p}</span>
          </Notice>
        ))
      ) : showOk && (
        <Notice tone="green">Your profile and CV pass the check. Each save is checked again, and the old version is kept in private/history.</Notice>
      )}
      <ResumeImport last={lastImportView()} reviewBase={reviewBase} />
      <ProfileTabs profile={profile} cv={cv} detailed={detailed} mode={getSetting(getDb(), "cvMode")} />
    </div>
  );
}

/** Where collects search, and where jobs may be. */
export function PlacesPanel() {
  return (
    <Panel title="Location lists" description="Where collects search, on LinkedIn and freehire, and where jobs may be. Make as many lists as you like; switch on the ones to use.">
      <LocationListsEditor initial={getSetting(getDb(), "locationLists")} />
    </Panel>
  );
}

/** What a collect looks for: the LinkedIn search and freehire's searches. */
/** What you want: your titles and levels, the AI helper, and the searches they make. */
export function WhatYouWantPanel() {
  const db = getDb();
  const prefs = getSetting(db, "jobPrefs");
  const places = activePlaces(db);
  let aiBlocked: string | null = null;
  try {
    loadProfile();
    loadCv();
  } catch {
    aiBlocked = "The AI needs your profile and CV first.";
  }
  return (
    <Panel title="What you want" description="The jobs to look for, in any field: your titles and levels. The app turns them into searches each site understands.">
      <SearchHelper
        prefs={prefs}
        keywords={getSetting(db, "searches").linkedin.keywords}
        linkedInOn={getSetting(db, "linkedInOn")}
        remote={places.remote}
        countries={[...places.countries]}
        aiBlocked={aiBlocked}
      />
    </Panel>
  );
}

export function SearchPanels() {
  const db = getDb();
  const searches = getSetting(db, "searches");
  const linkedIn = linkedInPlaces(getSetting(db, "locationLists"));
  return (
    <>
      <WhatYouWantPanel />
      <Panel title="How collects search" description="How far back, and how many pages each collect reads.">
        <SearchForm
          initial={{
            days: searches.days,
            perCollect: searches.linkedin.perCollect,
            focusPages: getSetting(db, "focusPages"),
            focusUnstated: getSetting(db, "focusUnstated"),
            linkedInOn: getSetting(db, "linkedInOn"),
            skipSites: getSetting(db, "skipSites"),
            focus: linkedIn.focus,
            places: linkedIn.others.length,
          }}
        />
      </Panel>
      <Panel
        title={`freehire searches (${searches.freehire.length})`}
        description="Each runs once per focus country of your lists that are on, reading all its pages, then once with your other places; the remote ones run when a list counts remote jobs. What you want, above, builds them."
      >
        <ul className="grid gap-2">
          {searches.freehire.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/40 p-2.5 text-sm">
              <span className="mr-1 font-medium">{s.name}</span>
              {Object.entries(s.params)
                .filter(([k]) => !["regions", "countries", "cities"].includes(k) || [s.params.work_mode ?? []].flat().includes("remote"))
                .map(([k, v]) => (
                  <ToneBadge key={k} title={`${k}: ${[v].flat().join(", ")}`}>
                    {k}: {[v].flat().join(", ").slice(0, 48)}
                    {[v].flat().join(", ").length > 48 ? "…" : ""}
                  </ToneBadge>
                ))}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

/** Where your data is, and its backups. */
export async function DataPanels() {
  const db = getDb();
  const backup = getSetting(db, "backup");
  const last = getSetting(db, "lastBackup");
  const folder = backup.folder ?? defaultBackupFolder();
  const tried = lastEnded(db, "backup");
  const failed = tried?.status === "failed" && backup.every !== "off" ? tried.error : null;
  return (
    <>
      <Panel
        title="Backups"
        description={`A copy of your jobs, drafts, CV and settings, made while the app is open. The newest ${KEEP} are kept.`}
        action={<BackUpNowButton busy={!!activeRun(db, "backup")} />}
      >
        <div className="grid gap-5">
          {failed && <Notice tone="red">The last backup didn&apos;t work: {failed}</Notice>}
          <p className="text-sm">
            <span className="text-muted-foreground">Last backup: </span>
            {last ? (
              <>
                {ago(last.at)}, {megabytes(last.bytes)}, in <span className="break-all">{last.path}</span>
              </>
            ) : (
              "none yet"
            )}
          </p>
          <BackupSettings key={`${backup.every} ${folder}`} initial={{ every: backup.every, folder }} places={await backupPlaces()} />
          {backup.every !== "off" && sameDisk(folder, homeDir()) && <Notice>This folder is on the same disk as your data. If that disk fails, both are lost: a second disk is safer.</Notice>}
          <Notice tone="orange">
            Backups hold everything, your API keys and email app password too. Keep the folder private{/onedrive|dropbox|google drive/i.test(folder) ? ". This one is sent to a cloud service" : ""}. The sign-ins of the browser that fills forms
            aren&apos;t included.
          </Notice>
        </div>
      </Panel>
      <Panel title="Where your data is" description="The desktop and browser versions can share this folder, one open at a time.">
        <div className="grid justify-items-start gap-3 text-sm">
          <p className="break-all">{homeDir()}</p>
          {process.env.JOB_HUNT_DESKTOP === "1" && (
            // The desktop program catches this address and asks for the folder itself (desktop/main.cjs).
            <a href="/desktop/bring-in" className={buttonVariants({ variant: "outline", size: "sm", className: "h-auto min-h-8 py-1.5 whitespace-normal" })}>
              Bring in data from the browser version or a backup
            </a>
          )}
        </div>
      </Panel>
    </>
  );
}

/** Which browser fills forms, whether it's open, and where its own profile lives. */
export async function BrowserPanel() {
  const running = await browserStatus();
  const found = findBrowsers();
  const byDefault = defaultBrowser();
  let chosen: ApplyBrowser | null = null;
  let problem: string | null = null;
  try {
    chosen = currentBrowser();
  } catch (err) {
    problem = (err as Error).message;
  }
  const fallback = found[0]?.name ?? "none found";
  const defaultLabel =
    byDefault.kind === "chromium"
      ? `Your default browser (${BROWSER_NAMES[byDefault.id]})`
      : byDefault.kind === "other"
        ? `Your default browser (${byDefault.name} can't fill forms, so ${fallback})`
        : `Your default browser (not known here, so ${fallback})`;
  return (
    <Panel title="Apply browser" description="The browser forms are filled in: a second window of it with a profile of its own, apart from your everyday browsing. Sign in to job sites in it when they ask; the app never types a password.">
      <div className="grid gap-5">
        <BrowserPicker initial={getSetting(getDb(), "applyBrowser")} found={found.map((b) => ({ id: b.id, name: b.name }))} defaultLabel={defaultLabel} />
        {problem && <Notice tone="red">{problem}</Notice>}
        <dl className="grid gap-2 text-sm sm:grid-cols-[140px_1fr]">
          <dt className="text-muted-foreground">Now</dt>
          <dd>{running.running ? <ToneBadge tone="green">Open · {chosen?.name ?? "browser"} · {running.version}</ToneBadge> : <ToneBadge>Not open</ToneBadge>}</dd>
          {chosen && (
            <>
              <dt className="text-muted-foreground">Program</dt>
              <dd className="break-all">{chosen.exe}</dd>
              <dt className="text-muted-foreground">Its profile</dt>
              <dd className="break-all">{chosen.profile} · each browser has its own, with its own sign-ins</dd>
            </>
          )}
          <dt className="text-muted-foreground">Port</dt>
          <dd>{running.port ? `127.0.0.1:${running.port}` : "A free one the browser picks each time it starts"}, reachable from this computer only. While it runs, programs on this computer could drive it: that’s why it has its own profile.</dd>
          <dt className="text-muted-foreground">Found here</dt>
          <dd>{found.length ? found.map((b) => b.name).join(", ") : "No Chromium-based browser"}</dd>
        </dl>
        {!running.running && chosen && (
          <div>
            <OpenBrowserButton />
          </div>
        )}
      </div>
    </Panel>
  );
}

/** Where the emails you send from the app come from: your address and an app password. */
export function SendingPanel() {
  const db = getDb();
  const sender = getSetting(db, "mailSender");
  let defaultName = "";
  try {
    defaultName = loadCv().name;
  } catch {
    // No CV yet: you type your name.
  }
  const perDay = getSetting(db, "emailsPerDay");
  return (
    <Panel title="Sending" description={`The app emails a person only when you press Send on their card and confirm. At most ${perDay} a day, one at a time. Gmail keeps them in your Sent folder.`}>
      <SenderSettings
        defaultName={defaultName}
        saved={sender && { provider: sender.provider, address: sender.address, name: sender.name, host: sender.host, port: sender.port, savedAt: sender.savedAt, tested: sender.testedAt ? ago(sender.testedAt) : null }}
      />
      {sender && <p className="mt-3 text-xs text-muted-foreground">Sent today: {sentToday(db)} of {perDay}.</p>}
    </Panel>
  );
}

/** Reading Gmail (read-only) for replies: the connection, how often, and what's kept. */
export function GmailPanel() {
  const db = getDb();
  const client = readClient();
  const gmail = getSetting(db, "gmail");
  const lastCheck = lastEnded(db, "mail")?.finishedAt ?? null;
  return (
    <Panel title="Reading Gmail" description="Read-only: the app looks for replies to the applications and emails you sent. This connection can never send, delete or change an email.">
      <div className="grid gap-4">
        <dl className="grid gap-2 text-sm sm:grid-cols-[140px_1fr]">
          <dt className="text-muted-foreground">Now</dt>
          <dd>
            {!client ? (
              <ToneBadge tone="red">Your OAuth client is missing</ToneBadge>
            ) : !gmail ? (
              <ToneBadge>Not connected</ToneBadge>
            ) : gmail.expired ? (
              <ToneBadge tone="orange">Google stopped taking it: reconnect</ToneBadge>
            ) : (
              <ToneBadge tone="green">
                Connected · {gmail.email} · since {day(gmail.connectedAt)}
              </ToneBadge>
            )}
          </dd>
          {gmail && !gmail.expired && (
            <>
              <dt className="text-muted-foreground">Checks by itself</dt>
              <dd>
                {autoOn(db, "mail") ? `Every ${getSetting(db, "gmailEveryHours")} h` : "Off"}
                {lastCheck ? ` · last checked ${ago(lastCheck)}` : ""} ·{" "}
                <Link href="/settings?tab=automatic" className="font-medium text-primary hover:underline">
                  change in Automatic
                </Link>
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Access</dt>
          <dd>
            Read-only (gmail.readonly). Revoke it any time in <ExternalLink href="https://myaccount.google.com/permissions">your Google account</ExternalLink>.
          </dd>
          <dt className="text-muted-foreground">Your OAuth client</dt>
          <dd className="break-all">
            {oauthFile()}
            {client ? "" : ": put your Google Cloud project's Desktop app client there, as {\"clientId\": …, \"clientSecret\": …}."}
          </dd>
          <dt className="text-muted-foreground">What&apos;s kept</dt>
          <dd>Each email about an application: its sender, subject, date and Claude&apos;s one-line summary. Never its text: that goes to Claude once.</dd>
          <dt className="text-muted-foreground">How long</dt>
          <dd>While your Google Cloud app is in Testing, Google ends the connection after 7 days: press Reconnect then.</dd>
        </dl>
        {client && (
          <div className="flex flex-wrap items-center gap-3">
            {(!gmail || gmail.expired) && <ConnectGmailButton again={!!gmail} />}
            {gmail && <DisconnectGmailButton />}
          </div>
        )}
      </div>
    </Panel>
  );
}

/** The work the app may start by itself, each with its switch. */
export async function AutoPanel() {
  const db = getDb();
  const gates = await closedFeatures(db);
  const needs: Partial<Record<AutoTask, Feature>> = { collect: "collect", fit: "fit", draft: "draft", research: "companies", opinions: "companies" };
  const gmail = getSetting(db, "gmail");
  const notes = Object.fromEntries(
    AUTO_TASKS.map((task) => {
      if (task === "mail" && (!gmail || gmail.expired)) return [task, gmail ? "Gmail needs reconnecting first: see the Email tab." : "Connect Gmail first: see the Email tab."];
      const closed = needs[task] && gates[needs[task]];
      if (closed) return [task, `Closed for now, needs ${closed.needs}. ${closed.why}`];
      if (task !== "collect" && task !== "mail" && task !== "freshness") return [task, undefined];
      const last = lastEnded(db, task)?.finishedAt;
      return [task, last ? `Last ran ${ago(last)}.` : "Never ran yet."];
    }),
  );
  return (
    <Panel title="Automatic tasks" description="The work the app may start by itself. Switch each on or off; it saves as you flip it.">
      <AutoTasks initial={{ on: getSetting(db, "autoTasks"), collectEveryHours: getSetting(db, "collectEveryHours"), gmailEveryHours: getSetting(db, "gmailEveryHours"), notes }} />
    </Panel>
  );
}

/** The desktop version's own version, and looking for a newer one. The browser version is updated with its code instead. */
export function UpdatePanel() {
  return (
    <Panel title="Updates" description="New versions come from the app's public page on GitHub. Nothing is downloaded or installed before you say yes.">
      <div className="grid justify-items-start gap-4 text-sm">
        <p>
          <span className="text-muted-foreground">You have </span>Job Hunt {process.env.JOB_HUNT_VERSION}
        </p>
        <UpdateSwitch initial={getSetting(getDb(), "updateCheck")} />
        {/* The desktop program catches this address and answers in its own dialog (desktop/main.cjs). */}
        <a href="/desktop/check-updates" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Look for a new version now
        </a>
      </div>
    </Panel>
  );
}
