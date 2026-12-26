/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads its files this way */
/**
 * New versions: looks on the public GitHub page once a day (Settings, Updates switches that off) or when you ask, and
 * downloads and installs one only after you said yes. The download is checked against the page's own fingerprint of it.
 */
const { app, shell } = require("electron");

const PAGE = "https://github.com/AbdenourWN/job-hunt-app/releases/latest";
const HOUR = 3_600_000;

/** GitHub gives a version's notes as HTML: the text of it, short enough for a dialog. */
function plain(html) {
  const text = String(html ?? "")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" })[e])
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
  return text.length > 700 ? `${text.slice(0, 700).trimEnd()}…` : text;
}

/** tell: shows a dialog and gives the number of the button; stopAll: ends the app's programs before the installer runs. */
exports.updates = ({ tell, progress, memory, remember, log, workNow, stopAll, wanted, hidden }) => {
  // An installed Windows program and an AppImage can replace themselves. Other Linux packages belong to the system.
  const replaces = process.platform === "win32" || !!process.env.APPIMAGE;
  let made = null;
  let busy = null;
  let percent = 0;
  let ready = null;

  function updater() {
    if (made) return made;
    const { autoUpdater } = require("electron-updater");
    autoUpdater.logger = { info: (m) => log(`[update] ${m}`), warn: (m) => log(`[update] ${m}`), error: (m) => log(`[update] ${m}`) };
    autoUpdater.autoDownload = false;
    // Only a version you agreed to is ever downloaded, so only that one is installed when you close.
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.disableWebInstaller = true;
    // It would send GitHub a number that is yours alone, to update only some people. Everybody gets the same one here.
    autoUpdater.stagingUserIdPromise = { value: Promise.resolve("00000000-0000-0000-0000-000000000000") };
    autoUpdater.on("download-progress", (p) => progress((percent = p.percent) / 100));
    return (made = autoUpdater);
  }

  async function offerRestart() {
    const version = ready;
    if ((await tell({ type: "info", message: `Job Hunt ${version} is ready.`, detail: "Restarting takes less than a minute. Your data stays as it is.", buttons: ["Restart now", "When I close Job Hunt"], defaultId: 0, cancelId: 1 })) !== 0) return;
    const work = await workNow().catch(() => null);
    if (work && (await tell({ type: "question", message: "Job Hunt is still working. Restart it anyway?", detail: `${work.what}\n\nIt carries on after the restart.`, buttons: ["Wait until I close it", "Restart now"], defaultId: 0, cancelId: 0 })) === 0) return;
    await stopAll();
    updater().quitAndInstall(hidden, !hidden);
  }

  async function download(version) {
    busy = "downloading";
    percent = 0;
    try {
      progress(0.01);
      await updater().downloadUpdate();
      ready = version;
    } catch (err) {
      log(`[update] not downloaded: ${err.message}`);
      const again = await tell({ type: "warning", message: `Job Hunt ${version} wasn't downloaded.`, detail: `${err.code === "ERR_CHECKSUM_MISMATCH" ? "The file arrived damaged, so it was thrown away." : "The connection may have dropped."} Nothing has changed here.`, buttons: ["OK", "Open the download page"], defaultId: 0, cancelId: 0 });
      if (again === 1) void shell.openExternal(PAGE);
    } finally {
      busy = null;
      progress(-1);
    }
    if (ready) await offerRestart();
  }

  /** byHand: you pressed the button, so it always answers, and a version you skipped counts too. */
  async function check(byHand) {
    if (!app.isPackaged) return byHand ? void (await tell({ type: "info", message: "Only the installed program can update itself.", buttons: ["OK"] })) : undefined;
    if (busy === "downloading") return byHand ? void (await tell({ type: "info", message: `The new version is downloading: ${Math.round(percent)}%.`, buttons: ["OK"] })) : undefined;
    if (busy) return;
    if (ready) return byHand ? offerRestart() : undefined;
    busy = "checking";
    let found;
    try {
      found = await updater().checkForUpdates();
    } catch (err) {
      log(`[update] not checked: ${err.message.split("\n")[0]}`);
      if (byHand) await tell({ type: "warning", message: "Couldn't look for a new version.", detail: "The download page didn't answer, or has no version yet. Try again later.", buttons: ["OK"] });
      return;
    } finally {
      busy = null;
    }
    remember({ updateCheckedAt: Date.now() });
    if (!found?.isUpdateAvailable) {
      // The download this version came from, or one that was taken back: as big as the program, and no use any more.
      await updater().getOrCreateDownloadHelper().then((h) => h.clear());
      if (byHand) await tell({ type: "info", message: "You have the newest version.", detail: `Job Hunt ${app.getVersion()}`, buttons: ["OK"] });
      return;
    }
    const { version, releaseNotes, files } = found.updateInfo;
    if (!byHand && memory().updateSkipped === version) return;
    const size = files?.[0]?.size;
    const how = replaces ? `The download is ${size ? `at most ${Math.round(size / 1e6)} MB` : "about 150 MB"}. You can go on working meanwhile.` : "You download and install it yourself, from its page.";
    const said = await tell({
      type: "question",
      message: `Job Hunt ${version} is out. ${replaces ? "Download it?" : "Open its page?"}`,
      detail: [`You have ${app.getVersion()}.`, plain(releaseNotes), how].filter(Boolean).join("\n\n"),
      buttons: ["Later", replaces ? "Download" : "Open the page", "Skip this version"],
      defaultId: 1,
      cancelId: 0,
    });
    if (said === 2) remember({ updateSkipped: version });
    if (said !== 1) return;
    if (replaces) await download(version);
    else void shell.openExternal(PAGE);
  }

  /** Looks a little after the start, then once a day while it stays open. */
  function watch() {
    if (hidden || !app.isPackaged) return;
    const look = async () => {
      if (Date.now() - (memory().updateCheckedAt ?? 0) < 20 * HOUR || !(await wanted())) return;
      await check(false);
    };
    const quietly = () => void look().catch((err) => log(`[update] ${err.message}`));
    setTimeout(quietly, 20_000);
    setInterval(quietly, HOUR);
  }

  return { check, watch };
};
