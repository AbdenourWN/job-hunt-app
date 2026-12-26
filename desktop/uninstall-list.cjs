/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads this file this way */
/**
 * Runs once the program is packed, before the Windows installer is made: writes the uninstaller's list of what to delete,
 * and the installer's pictures.
 *
 * electron-builder's own uninstaller deletes the whole folder it is in, with anything else there. That once deleted a
 * folder of projects. This one deletes the files it installed, by name, then the folders left empty, and nothing else.
 */
const fs = require("node:fs");
const path = require("node:path");
const { makeArt } = require("./art.cjs");

/** Next.js's caches, made while the program runs, inside a folder only it has. */
const MADE_LATER = ["cache", "server\\route-cache"].map((f) => `resources\\app\\.next-desktop\\${f}`);

exports.default = async ({ appOutDir, electronPlatformName, packager }) => {
  if (electronPlatformName !== "win32") return;
  const files = [];
  const folders = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(at);
        folders.push(path.relative(appOutDir, at)); // after what is inside it
      } else files.push(path.relative(appOutDir, at));
    }
  })(appOutDir);
  const odd = [...files, ...folders].find((f) => !/^[\x20-\x7e]+$/.test(f) || /["`]/.test(f));
  if (odd) throw new Error(`The uninstaller can't name this file: ${odd}`);

  // resources\elevate.exe and the uninstaller are added after this point.
  const added = ["resources\\elevate.exe", `Uninstall ${packager.appInfo.productFilename}.exe`, "uninstallerIcon.ico", "resources\\app-update.yml"];
  const inside = (f) => `"$INSTDIR\\${f.replaceAll("$", "$$$$")}"`;
  const updater = `$LOCALAPPDATA\\${packager.appInfo.updaterCacheDirName}`;
  const lines = [
    // The longest path inside the program, for the check that Windows can open it (installer.nsh).
    `!define LONGEST_PATH ${Math.max(...[...files, ...added].map((f) => f.length)) + 1}`,
    "!macro customRemoveFiles",
    "  SetOutPath $TEMP",
    ...MADE_LATER.map((f) => `  RMDir /r ${inside(f)}`),
    ...[...files, ...added].map((f) => `  Delete ${inside(f)}`),
    ...folders.map((f) => `  RMDir ${inside(f)}`),
    '  RMDir "$INSTDIR"',
    // The installer keeps a copy of itself, as big as the program, for the next update. An update runs this too, and needs it.
    "  ${ifNot} ${isUpdated}",
    '    Delete "$LOCALAPPDATA\\${APP_INSTALLER_STORE_FILE}"',
    // And what update.cjs downloaded for the next version.
    ...["pending\\Job-Hunt-Setup-*.exe", "pending\\temp-Job-Hunt-Setup-*.exe", "pending\\update-info.json", "pending\\current.blockmap", "current.blockmap"].map((f) => `    Delete "${updater}\\${f}"`),
    `    RMDir "${updater}\\pending"`,
    `    RMDir "${updater}"`,
    "  ${endIf}",
    "!macroend",
  ];
  fs.writeFileSync(path.join(__dirname, "out", "uninstall.nsh"), `${lines.join("\r\n")}\r\n`);
  makeArt();
  console.log(`  • the uninstaller deletes ${files.length + added.length} files by name`);
};
