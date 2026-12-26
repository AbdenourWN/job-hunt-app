; The pages of the Windows installer and uninstaller, for electron-builder's own script (its assisted installer).
; It calls the custom* macros below by name. What the uninstaller does with your data is in src/data/remove.ts.
;
; Two rules, since a trial once deleted a folder of projects: the program only goes in a folder of its own that is new or
; empty, and the uninstaller deletes its files by name (customRemoveFiles, written by uninstall-list.cjs).

!include WordFunc.nsh
!include "${PROJECT_DIR}\out\uninstall.nsh"
!define ART "${PROJECT_DIR}\out\art"
!define DATA "$APPDATA\${PRODUCT_FILENAME}"

ManifestDPIAware true
SetFont "Segoe UI" 9
AutoCloseWindow true
MiscButtonText "&Back" "&Next" "Cancel" "&Close"
InstallButtonText "&Install"
UninstallButtonText "&Remove"

!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${ART}\top-96.bmp"

!define INK 111827
!define SOFT 4B5563
!define TITLE 1E1B4B
!define RED 7F1D1D
!define REDBAR B91C1C
!define GREEN 14532D
!define GREENBAR 15803D
!define LINK 1D4ED8

Var page       ; the page being made
Var part       ; the control made last
Var topHeight  ; of the strip across the top, in pixels
Var wide       ; the window's inside
Var tall       ; a page's height, strip included
Var bigFont
Var boldFont
Var smallFont

!macro customHeader
  !ifdef BUILD_UNINSTALLER
    UninstallCaption "Remove ${PRODUCT_NAME}"
  !else
    Caption "${PRODUCT_NAME} ${VERSION} Setup"
  !endif
!macroend

; Only for your own account: never the page that asks.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; ---------------------------------------------------------------- shared by both

!macro ourArt DPI
  File "/oname=$PLUGINSDIR\side.bmp" "${ART}\side-${DPI}.bmp"
  File "/oname=$PLUGINSDIR\top.bmp" "${ART}\top-${DPI}.bmp"
!macroend

; The usual label is see-through, which Windows paints in an uncertain order. These have the page's own white.
!define OurLabel "nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_NOTIFY} 0"

; Words on a page. X, Y, W and H are the installer's units.
!macro ourWords X Y W H COLOR TEXT
  ${OurLabel} ${X}u ${Y}u ${W}u ${H}u "${TEXT}"
  Pop $part
  SetCtlColors $part ${COLOR} FFFFFF
!macroend
!define OurWords "!insertmacro ourWords"

!macro ourBar X Y H COLOR
  ${OurLabel} ${X}u ${Y}u 2u ${H}u ""
  Pop $part
  SetCtlColors $part ${COLOR} ${COLOR}
!macroend
!define OurBar "!insertmacro ourBar"

!macro ourCheck X Y W TEXT
  ${NSD_CreateCheckBox} ${X}u ${Y}u ${W}u 10u "${TEXT}"
  Pop $part
  SetCtlColors $part ${INK} FFFFFF
!macroend
!define OurCheck "!insertmacro ourCheck"

!macro ourLink X Y W TEXT FUNCTION
  ${NSD_CreateLink} ${X}u ${Y}u ${W}u 10u "${TEXT}"
  Pop $part
  SetCtlColors $part ${LINK} FFFFFF
  ${NSD_OnClick} $part ${FUNCTION}
!macroend
!define OurLink "!insertmacro ourLink"

!macro ourButton TEXT
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${TEXT}"
!macroend
!define OurNextButton "!insertmacro ourButton"

; Nothing to go back to or cancel any more: the one button takes the place at the end.
!macro ourOnlyButton
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 2
  ShowWindow $0 ${SW_HIDE}
  System::Call '*(i, i, i, i) p .r2'
  System::Call 'user32::GetWindowRect(p r0, p r2)'
  System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p r2, i 2)'
  System::Call '*$2(i .r3, i .r4, i, i)'
  System::Free $2
  GetDlgItem $0 $HWNDPARENT 1
  System::Call 'user32::SetWindowPos(p r0, p 0, i r3, i r4, i 0, i 0, i 0x15)'
!macroend

!macro ourFunctions UN
  ; Once, before the first page: the picture for this screen's scale, and room for pages as wide as the window.
  Function ${UN}ourLook
    InitPluginsDir
    System::Call 'user32::GetDC(p 0) p .r0'
    System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i .r1'
    System::Call 'user32::ReleaseDC(p 0, p r0)'
    ${if} $1 > 168
      !insertmacro ourArt 192
    ${elseif} $1 > 144
      !insertmacro ourArt 168
    ${elseif} $1 > 120
      !insertmacro ourArt 144
    ${elseif} $1 > 96
      !insertmacro ourArt 120
    ${else}
      !insertmacro ourArt 96
    ${endif}
    CreateFont $bigFont "Segoe UI Semibold" 15 400
    CreateFont $boldFont "Segoe UI" 9 700
    CreateFont $smallFont "Segoe UI" 8 400

    System::Call '*(i, i, i, i) p .r2'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p r2)'
    System::Call '*$2(i, i, i .r3, i)'
    StrCpy $wide $3
    GetDlgItem $0 $HWNDPARENT 1034
    System::Call 'user32::GetClientRect(p r0, p r2)'
    System::Call '*$2(i, i, i, i .r3)'
    StrCpy $topHeight $3
    GetDlgItem $0 $HWNDPARENT 1044
    System::Call 'user32::GetClientRect(p r0, p r2)'
    System::Call '*$2(i, i, i, i .r3)'
    StrCpy $tall $3
    System::Free $2

    ; The strip's words are drawn into its picture (ourTop). The usual ones stay as one pixel: screen readers read them.
    GetDlgItem $0 $HWNDPARENT 1037
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 1, i 1, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1038
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 1, i 1, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1028
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 0, i 0, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1256
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 0, i 0, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1036
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 1046
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i $wide, i $topHeight, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1035
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i $tall, i $wide, i 2, i 0x14)'
    IntOp $1 $tall - $topHeight
    GetDlgItem $0 $HWNDPARENT 1018
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i $topHeight, i $wide, i r1, i 0x14)'
  FunctionEnd

  ; The strip across the top, with its two lines. Takes: title, line under it.
  Function ${UN}ourTop
    Exch $R1
    Exch
    Exch $R0
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\top.bmp", i 0, i $wide, i $topHeight, i 0x10) p .r1'
    System::Call 'gdi32::CreateCompatibleDC(p 0) p .r2'
    System::Call 'gdi32::SelectObject(p r2, p r1) p .r3'
    System::Call 'gdi32::SetBkMode(p r2, i 1)'
    CreateFont $4 "Segoe UI Semibold" 11 400
    System::Call 'gdi32::SelectObject(p r2, p r4) p .s'
    System::Call 'gdi32::SetTextColor(p r2, i 0xFFFFFF)'
    IntOp $0 $topHeight / 7
    StrLen $4 $R0
    IntOp $5 $topHeight / 3
    System::Call 'gdi32::TextOut(p r2, i r5, i r0, t R0, i r4)'
    CreateFont $4 "Segoe UI" 9 400
    System::Call 'gdi32::SelectObject(p r2, p r4)'
    System::Call 'gdi32::SetTextColor(p r2, i 0xFFE2DB)'
    IntOp $0 $topHeight * 13
    IntOp $0 $0 / 25
    StrLen $4 $R1
    System::Call 'gdi32::TextOut(p r2, i r5, i r0, t R1, i r4)'
    Pop $4
    System::Call 'gdi32::SelectObject(p r2, p r4)'
    System::Call 'gdi32::SelectObject(p r2, p r3)'
    System::Call 'gdi32::DeleteDC(p r2)'
    GetDlgItem $0 $HWNDPARENT 1037
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$R0"
    GetDlgItem $0 $HWNDPARENT 1038
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$R1"
    GetDlgItem $0 $HWNDPARENT 1046
    SendMessage $0 ${STM_SETIMAGE} 0 $1 $2
    ${if} $2 <> 0
      System::Call 'gdi32::DeleteObject(p r2)'
    ${endif}
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Pop $R0
    Pop $R1
  FunctionEnd

  ; A page with the tall picture: the first and the last. Takes its title.
  Function ${UN}ourBigPage
    Exch $R0
    nsDialogs::Create 1044
    Pop $page
    SetCtlColors $page ${INK} FFFFFF
    IntOp $0 $wide * 109
    IntOp $0 $0 / 332
    ${NSD_CreateBitmap} 0 0 $0 $tall ""
    Pop $part
    System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\side.bmp", i 0, i r0, i $tall, i 0x10) p .r1'
    SendMessage $part ${STM_SETIMAGE} 0 $1
    ${OurWords} 122 12 200 18 ${TITLE} "$R0"
    SendMessage $part ${WM_SETFONT} $bigFont 0
    Pop $R0
  FunctionEnd

  ; A page under the strip. Takes: title, line under it.
  Function ${UN}ourPage
    Call ${UN}ourTop
    nsDialogs::Create 1018
    Pop $page
    SetCtlColors $page ${INK} FFFFFF
  FunctionEnd

  ; Gives the page with the progress bar the same look. Takes what it says over the bar.
  Function ${UN}ourProgress
    Exch $R0
    FindWindow $0 "#32770" "" $HWNDPARENT
    SetCtlColors $0 ${INK} FFFFFF
    IntOp $1 $tall - $topHeight
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i $topHeight, i $wide, i r1, i 0x14)'
    IntOp $3 $wide * 16
    IntOp $3 $3 / 332
    IntOp $4 $wide * 300
    IntOp $4 $4 / 332
    IntOp $5 $topHeight * 10
    IntOp $5 $5 / 35
    GetDlgItem $1 $0 1006
    SetCtlColors $1 ${INK} FFFFFF
    System::Call 'user32::SetWindowPos(p r1, p 0, i r3, i r5, i r4, i r5, i 0x14)'
    SendMessage $1 ${WM_SETTEXT} 0 "STR:$R0"
    IntOp $2 $topHeight * 23
    IntOp $2 $2 / 35
    GetDlgItem $1 $0 1004
    System::Call 'user32::SetWindowPos(p r1, p 0, i r3, i r2, i r4, i r5, i 0x14)'
    System::Call 'user32::InvalidateRect(p r0, p 0, i 1)'
    Pop $R0
  FunctionEnd
!macroend

; Closes the program first when it runs. Only what runs from this very folder counts, not one whose name starts the same.
!macro customCheckAppRunning
  System::Call 'kernel32::SetEnvironmentVariable(t "JOB_HUNT_DIR", t "$INSTDIR\")'
  !define OURS "function ours { @(Get-CimInstance Win32_Process | ? { $$_.ExecutablePath -and $$_.Name -notlike 'Uninstall*' -and $$_.ExecutablePath.StartsWith($$env:JOB_HUNT_DIR, 'OrdinalIgnoreCase') }) };"
  ${if} ${isUpdated}
    ; It is closing by itself.
    nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "${OURS} for ($$i = 0; $$i -lt 20 -and (ours).Count; $$i++) { Start-Sleep -m 300 }; exit [Math]::Min((ours).Count, 9)"`
  ${else}
    nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "${OURS} exit [Math]::Min((ours).Count, 9)"`
  ${endif}
  Pop $R0
  ${if} $R0 != 0
    ${if} $R0 == "error"
    ${orIf} $R0 > 9
      ; No PowerShell here: by its name, then.
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
      ${if} $R0 == 0
        StrCpy $R0 "named"
      ${else}
        StrCpy $R0 0
      ${endif}
    ${endif}
  ${endif}
  ${if} $R0 != 0
    ${ifNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} is open. Close it and go on?$\r$\n$\r$\nWhat it is working on stops, and carries on the next time you open it." /SD IDOK IDOK closeIt
      SetErrorLevel 1
      Quit
      closeIt:
    ${endif}
    askedToClose:
    ${if} $R0 == "named"
      ${nsProcess::KillProcess} "${APP_EXECUTABLE_FILENAME}" $R0
      Sleep 1500
    ${else}
      ; Asks its window first, so it can finish what it writes.
      nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "${OURS} ours | %{ try { [void](Get-Process -Id $$_.ProcessId).CloseMainWindow() } catch {} }; for ($$i = 0; $$i -lt 16 -and (ours).Count; $$i++) { Start-Sleep -m 500 }; ours | %{ Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -m 500; exit [Math]::Min((ours).Count, 9)"`
      Pop $R0
      ${if} $R0 != 0
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} couldn't be closed. Close it yourself, then press Retry." /SD IDCANCEL IDRETRY askedToClose
        SetErrorLevel 1
        Quit
      ${endif}
    ${endif}
  ${endif}
  !undef OURS
!macroend

!ifndef BUILD_UNINSTALLER
; ---------------------------------------------------------------- the installer

!define MUI_CUSTOMFUNCTION_GUIINIT ourLook

Var have       ; the version that is installed, or nothing
Var picked     ; the folder on the page
Var field
Var typed
Var why        ; what is wrong with it, or nothing
Var more       ; and what to do about it
Var whyBar
Var whyText
Var moreText
Var menuBox
Var deskBox
Var noMenu
Var noDesk
Var openBox

!macro customInit
  ${if} $perUserInstallationFolder != ""
  ${andIf} ${FileExists} "$perUserInstallationFolder\${APP_EXECUTABLE_FILENAME}"
    ReadRegStr $have HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${if} $have == ""
      StrCpy $have "?"
    ${endif}
  ${endif}
  StrCpy $picked $INSTDIR
  ${if} $have == ""
  ${andIf} $INSTDIR == $perUserInstallationFolder
    ; Its folder was deleted by hand: start afresh.
    StrCpy $picked "$LOCALAPPDATA\Programs\${APP_FILENAME}"
  ${endif}
  ; Without its pages, nobody could be told: a folder it may not use ends it, before anything is changed.
  ${if} ${Silent}
    StrCpy $INSTDIR $picked
    ${if} $have == ""
    ${orIf} $INSTDIR != $perUserInstallationFolder
      Call checkFolder
      ${if} $why == ""
        Call checkPlace
      ${endif}
      ${if} $why != ""
        SetErrorLevel 3
        Quit
      ${endif}
    ${endif}
  ${endif}
!macroend

!macro customInstall
  ${if} $noMenu == 1
    WinShell::UninstShortcut "$newStartMenuLink"
    Delete "$newStartMenuLink"
    StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${endif}
  ${if} $noDesk == 1
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
  ${endif}
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGE_FUNCTION_FULLWINDOW
  !insertmacro ourFunctions ""
  Page custom welcomePage "" " "

  Function welcomePage
    ${if} ${isUpdated}
      Abort
    ${endif}
    ${if} $have == ""
      Push "Welcome to ${PRODUCT_NAME}"
      Call ourBigPage
      ${OurWords} 122 38 196 20 ${INK} "Finds jobs, writes a CV and cover letter for each one, and keeps track of your applications."
      ${OurWords} 122 64 196 20 ${INK} "It runs on this computer. You read everything before it goes out."
      ${OurWords} 122 90 196 10 ${SOFT} "No administrator password is needed."
    ${else}
      ${VersionCompare} "${VERSION}" "$have" $0
      ${if} $0 == 2
      ${andIf} $have != "?"
        Push "You have a newer one"
        Call ourBigPage
        ${OurWords} 122 38 196 20 ${INK} "This is ${PRODUCT_NAME} ${VERSION}, and $have is installed."
        ${OurWords} 122 64 196 30 ${INK} "An older version can't open what a newer one saved, so this one doesn't replace it. Nothing was changed."
        GetDlgItem $0 $HWNDPARENT 1
        EnableWindow $0 0
      ${elseif} $0 == 0
        Push "${PRODUCT_NAME} is already here"
        Call ourBigPage
        ${OurWords} 122 38 196 20 ${INK} "Version ${VERSION} is installed. Installing it again repairs a damaged program."
        ${OurWords} 122 64 196 20 ${INK} "Your jobs, CV, letters and settings stay as they are."
        ${OurNextButton} "&Install again"
      ${else}
        Push "Update ${PRODUCT_NAME}"
        Call ourBigPage
        ${if} $have == "?"
          ${OurWords} 122 38 196 20 ${INK} "This installs version ${VERSION} over the one you have."
        ${else}
          ${OurWords} 122 38 196 20 ${INK} "You have version $have. This one is ${VERSION}."
        ${endif}
        ${OurWords} 122 64 196 20 ${INK} "Your jobs, CV, letters and settings stay as they are."
        ${OurNextButton} "&Update"
      ${endif}
    ${endif}
    Call muiPageLoadFullWindow
    nsDialogs::Show
    Call muiPageUnloadFullWindow
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  Page custom folderPage folderLeave " "
  Page custom shortcutsPage shortcutsLeave " "

  Function folderPage
    ${if} ${isUpdated}
    ${orIf} $have != ""
      Abort
    ${endif}
    Push "Where to install"
    Push "The usual folder is fine for most people."
    Call ourPage
    ${OurWords} 16 10 300 10 ${INK} "${PRODUCT_NAME} gets a &folder of its own here:"
    ${NSD_CreateText} 16u 22u 240u 13u "$picked"
    Pop $field
    ${NSD_OnChange} $field folderChanged
    ${NSD_CreateBrowseButton} 262u 21.5u 54u 14u "&Change..."
    Pop $part
    ${NSD_OnClick} $part folderButton
    System::Int64Op ${APP_64_UNPACKED_SIZE} / 1024
    Pop $0
    ${OurWords} 16 44 300 10 ${INK} "Space needed: $0 MB"
    ${OurWords} 16 58 300 20 ${SOFT} "Your jobs, CV and letters are kept in another place, so they stay when you update or remove the program."
    ${OurBar} 16 86 32 ${REDBAR}
    StrCpy $whyBar $part
    ${OurWords} 23 86 293 10 ${RED} ""
    StrCpy $whyText $part
    SendMessage $part ${WM_SETFONT} $boldFont 0
    ${OurWords} 23 97 293 21 ${RED} ""
    StrCpy $moreText $part
    Push 0
    Call folderChanged
    nsDialogs::Show
  FunctionEnd

  Function folderChanged
    Pop $0
    ${NSD_GetText} $field $typed
    StrCpy $picked $typed
    Call ownFolder
    Call checkFolder
    ${if} $why == ""
    ${andIf} $picked != $typed
      StrCpy $more "It goes in $picked"
    ${endif}
    Call sayWhy
  FunctionEnd

  Function sayWhy
    ${NSD_SetText} $whyText "$why"
    ${NSD_SetText} $moreText "$more"
    GetDlgItem $0 $HWNDPARENT 1
    ${if} $why == ""
      ShowWindow $whyBar ${SW_HIDE}
      SetCtlColors $moreText ${SOFT} FFFFFF
      EnableWindow $0 1
    ${else}
      ShowWindow $whyBar ${SW_SHOW}
      SetCtlColors $moreText ${RED} FFFFFF
      EnableWindow $0 0
    ${endif}
  FunctionEnd

  Function folderButton
    Pop $0
    nsDialogs::SelectFolderDialog "Pick where ${PRODUCT_NAME} goes. It makes a folder of its own there." "$picked"
    Pop $0
    ${if} $0 != error
      StrCpy $picked $0
      Call ownFolder
      ${NSD_SetText} $field "$picked"
    ${endif}
  FunctionEnd

  Function folderLeave
    ${NSD_GetText} $field $picked
    Call ownFolder
    Call checkFolder
    ${if} $why == ""
      Call checkPlace
    ${endif}
    ${if} $why != ""
      Call sayWhy
      Abort
    ${endif}
    StrCpy $INSTDIR $picked
  FunctionEnd

  Function shortcutsPage
    ${if} ${isUpdated}
    ${orIf} $have != ""
      Abort
    ${endif}
    Push "Shortcuts"
    Push "Where do you want to open ${PRODUCT_NAME} from?"
    Call ourPage
    ${OurCheck} 16 12 300 "&Start menu"
    StrCpy $menuBox $part
    ${OurCheck} 16 28 300 "&Desktop"
    StrCpy $deskBox $part
    ${if} $noMenu != 1
      ${NSD_Check} $menuBox
    ${endif}
    ${if} $noDesk != 1
      ${NSD_Check} $deskBox
    ${endif}
    ${OurWords} 16 50 300 20 ${SOFT} "You can delete a shortcut at any time. That doesn't remove the program."
    ${OurNextButton} "&Install"
    nsDialogs::Show
  FunctionEnd

  Function shortcutsLeave
    ${NSD_GetState} $menuBox $0
    StrCpy $noMenu 0
    ${if} $0 != ${BST_CHECKED}
      StrCpy $noMenu 1
    ${endif}
    ${NSD_GetState} $deskBox $0
    StrCpy $noDesk 0
    ${if} $0 != ${BST_CHECKED}
      StrCpy $noDesk 1
    ${endif}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_SHOW installingPage
  Function installingPage
    ${if} ${isUpdated}
      Push "Updating ${PRODUCT_NAME}"
      Push "It opens again by itself."
    ${else}
      Push "Installing"
      Push "This takes about a minute."
    ${endif}
    Call ourTop
    Push "Copying the program..."
    Call ourProgress
  FunctionEnd
!macroend

!macro customFinishPage
  Page custom donePage doneLeave " "

  Function openIt
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function donePage
    ${if} ${isUpdated}
      ${if} ${isForceRun}
        StrCpy $1 "--updated"
        Call openIt
      ${endif}
      Abort
    ${endif}
    ${if} $have != ""
      Push "${PRODUCT_NAME} is up to date"
      Call ourBigPage
      ${OurWords} 122 38 196 20 ${INK} "Version ${VERSION} is installed. Your jobs, CV and letters are as you left them."
    ${elseif} ${FileExists} "${DATA}\workspace\data\job-hunt.db"
      Push "${PRODUCT_NAME} is ready"
      Call ourBigPage
      ${OurWords} 122 38 196 20 ${INK} "It found your data from before, and carries on where you left off."
    ${else}
      Push "${PRODUCT_NAME} is ready"
      Call ourBigPage
      ${OurWords} 122 38 196 20 ${INK} "The setup guide opens first. It helps you connect an AI and add your resume."
    ${endif}
    ${OurCheck} 122 66 196 "&Open ${PRODUCT_NAME} now"
    StrCpy $openBox $part
    ${NSD_Check} $openBox
    ${OurWords} 122 86 196 10 ${SOFT} "Your data is kept in"
    ${OurWords} 122 97 196 20 ${SOFT} "${DATA}"
    ${OurNextButton} "&Finish"
    !insertmacro ourOnlyButton
    Call muiPageLoadFullWindow
    nsDialogs::Show
  FunctionEnd

  Function doneLeave
    ${NSD_GetState} $openBox $0
    ${if} $0 == ${BST_CHECKED}
      HideWindow
      StrCpy $1 ""
      Call openIt
    ${endif}
  FunctionEnd

  ; $picked, with the program's own folder at its end when it isn't there yet.
  Function ownFolder
    StrCpy $1 $picked 2 1
    ${if} $1 != ":\"
      Return
    ${endif}
    ; Without "..", doubled slashes or a space at the end.
    System::Call 'kernel32::GetFullPathName(t "$picked", i ${NSIS_MAX_STRLEN}, t .r1, p 0) i .r2'
    ${if} $2 != 0
      StrCpy $picked $1
    ${endif}
    StrCpy $1 $picked 1 -1
    ${if} $1 == "\"
      StrCpy $picked $picked -1
    ${endif}
    StrLen $1 "\${PRODUCT_FILENAME}"
    StrCpy $1 $picked "" -$1
    ${if} $1 != "\${PRODUCT_FILENAME}"
      StrCpy $picked "$picked\${PRODUCT_FILENAME}"
    ${endif}
  FunctionEnd

  ; Whether the program may use $picked: says what is wrong in $why and $more. It changes nothing.
  Function checkFolder
    StrCpy $why ""
    StrCpy $more ""
    StrCpy $1 $picked 2 1
    ${if} $1 != ":\"
      StrCpy $why "Give the whole path, from its drive."
      StrCpy $more "Such as D:\Apps, or press Change."
      Return
    ${endif}
    StrCpy $1 $picked 3
    System::Call 'kernel32::GetDriveType(t r1) i .r2'
    ${if} $2 != 3
    ${andIf} $2 != 2
      StrCpy $why "$1 isn't a disk of this computer."
      StrCpy $more "Pick a folder on one that is always there. A network drive won't do."
      Return
    ${endif}
    ; In the folder of your data, removing one could take the other.
    StrLen $1 "${DATA}\"
    StrCpy $2 "$picked\" $1
    ${if} $2 == "${DATA}\"
      StrCpy $why "That is where your jobs and CV are kept."
      StrCpy $more "Pick another place for the program."
      Return
    ${endif}
    StrLen $1 "$WINDIR\"
    StrCpy $2 "$picked\" $1
    ${if} $2 == "$WINDIR\"
      StrCpy $why "That folder belongs to Windows."
      StrCpy $more "Pick another place."
      Return
    ${endif}
    StrLen $1 $picked
    IntOp $1 $1 + ${LONGEST_PATH}
    ${if} $1 > 255
      StrCpy $why "That path is too long."
      StrCpy $more "Windows couldn't open some of the program's files there. Pick a folder with a shorter name."
      Return
    ${endif}
    System::Call 'kernel32::GetFileAttributes(t "$picked") i .r1'
    ${if} $1 == -1
      Return
    ${endif}
    IntOp $2 $1 & 0x400
    ${if} $2 != 0
      StrCpy $why "That is a link to another folder."
      StrCpy $more "Pick a folder that isn't a link."
      Return
    ${endif}
    IntOp $2 $1 & 0x10
    ${if} $2 == 0
      StrCpy $why "There is a file with that name."
      StrCpy $more "Pick another place."
      Return
    ${endif}
    FindFirst $1 $2 "$picked\*"
    ${doWhile} $2 != ""
      ${if} $2 != "."
      ${andIf} $2 != ".."
        StrCpy $why "That folder already has other files in it."
        StrCpy $more "Pick another place, so nothing of yours gets mixed with the program. Nothing was changed."
        ${break}
      ${endif}
      FindNext $1 $2
    ${loop}
    FindClose $1
  FunctionEnd

  ; Whether it can be written, and has room: once, before going on.
  Function checkPlace
    StrCpy $1 $picked
    ${do}
      System::Call 'kernel32::GetFileAttributes(t r1) i .r2'
      ${if} $2 != -1
        ${break}
      ${endif}
      ${GetParent} $1 $1
    ${loopUntil} $1 == ""
    ; A test file in the closest folder there is, deleted at once.
    System::Call 'kernel32::GetTempFileName(t "$1\", t "jh", i 0, t .r3) i .r2'
    ${if} $2 == 0
      StrCpy $why "Your account can't write there."
      StrCpy $more "Pick a folder of your own, or the usual one: $LOCALAPPDATA\Programs"
      Return
    ${endif}
    Delete $3
    ; The files are unpacked in the temporary folder first.
    System::Int64Op ${APP_64_UNPACKED_SIZE} / 1024
    Pop $4
    StrCpy $1 $picked 3
    StrCpy $2 $TEMP 3
    ${if} $1 == $2
      IntOp $4 $4 * 2
    ${else}
      ${DriveSpace} $2 "/D=F /S=M" $3
      ${if} $3 < $4
        StrCpy $why "There isn't enough space on $2"
        StrCpy $more "Unpacking needs $4 MB there for a moment, and $3 MB is free."
        Return
      ${endif}
    ${endif}
    ${DriveSpace} $1 "/D=F /S=M" $3
    ${if} $3 < $4
      StrCpy $why "There isn't enough space on $1"
      StrCpy $more "Installing needs $4 MB there, and $3 MB is free."
    ${endif}
  FunctionEnd
!macroend

!else
; ---------------------------------------------------------------- the uninstaller

!define MUI_CUSTOMFUNCTION_UNGUIINIT un.ourLook

Var ok         ; 1 when the program could say what it keeps
Var any        ; 1 when there is anything
Var jobsBox
Var cvBox
Var keysBox
Var keysNote
Var signBox
Var backupLine
Var backupBox
Var backupNote
Var stayBar
Var stayText
Var wantJobs
Var wantCv
Var wantKeys
Var wantSign
Var noBackup
Var deleted
Var kept
Var stuck      ; a folder the Recycle Bin didn't take

; Asks the program itself, without its window. Its answer comes in a file.
!macro ourAsk WHAT MORE
  Delete "$PLUGINSDIR\answer.ini"
  System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app\remove.cjs" ${WHAT} "${DATA}" "$PLUGINSDIR\answer.ini" ${MORE}'
  Pop $0
  System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  ReadINIStr $ok "$PLUGINSDIR\answer.ini" answer ok
!macroend
!macro ourAnswer VAR KEY
  ReadINIStr ${VAR} "$PLUGINSDIR\look.ini" answer ${KEY}
!macroend

; One choice: its box, off when there is nothing of it, and a line about it. $9 is how far down it goes.
!macro ourChoice KEY TEXT BOX WANT
  ${NSD_CreateCheckBox} 16u $9u 300u 10u "${TEXT}"
  Pop ${BOX}
  SetCtlColors ${BOX} ${INK} FFFFFF
  ${NSD_OnClick} ${BOX} un.choice
  IntOp $9 $9 + 10
  !insertmacro ourAnswer $0 about_${KEY}
  ${OurLabel} 26u $9u 290u 9u "$0"
  Pop $part
  SetCtlColors $part ${SOFT} FFFFFF
  SendMessage $part ${WM_SETFONT} $smallFont 0
  IntOp $9 $9 + 12
  !insertmacro ourAnswer $0 has_${KEY}
  ${if} $0 != 1
    EnableWindow ${BOX} 0
  ${elseif} ${WANT} == 1
    ${NSD_Check} ${BOX}
  ${endif}
!macroend

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_INIT
  !insertmacro MUI_PAGE_FUNCTION_FULLWINDOW
  !insertmacro ourFunctions "un."
  UninstPage custom un.welcomePage "" " "
  UninstPage custom un.choicesPage un.choicesLeave " "

  Function un.openData
    Pop $0
    ExecShell "open" "${DATA}"
  FunctionEnd

  Function un.openBackups
    Pop $0
    !insertmacro ourAnswer $0 backupFolder
    ExecShell "open" "$0"
  FunctionEnd

  Function un.welcomePage
    ${ifNot} ${FileExists} "$PLUGINSDIR\look.ini"
      !insertmacro ourAsk look ""
      ${if} $ok == 1
        Rename "$PLUGINSDIR\answer.ini" "$PLUGINSDIR\look.ini"
        !insertmacro ourAnswer $any any
      ${endif}
    ${endif}
    Push "Remove ${PRODUCT_NAME}?"
    Call un.ourBigPage
    ${if} $any == 1
      ${OurWords} 122 38 196 10 ${INK} "This is what the app keeps on this computer:"
      ${OurWords} 122 54 66 10 ${INK} "Jobs"
      ${OurWords} 122 66 66 10 ${INK} "Drafts"
      ${OurWords} 122 78 66 10 ${INK} "CV and profile"
      ${OurWords} 122 90 66 10 ${INK} "Last backup"
      !insertmacro ourAnswer $0 jobs
      ${OurWords} 190 54 128 10 ${INK} "$0"
      SendMessage $part ${WM_SETFONT} $boldFont 0
      !insertmacro ourAnswer $0 drafts
      ${OurWords} 190 66 128 10 ${INK} "$0"
      SendMessage $part ${WM_SETFONT} $boldFont 0
      !insertmacro ourAnswer $0 has_cv
      ${if} $0 == 1
        StrCpy $0 "yes"
      ${else}
        StrCpy $0 "none"
      ${endif}
      ${OurWords} 190 78 128 10 ${INK} "$0"
      SendMessage $part ${WM_SETFONT} $boldFont 0
      !insertmacro ourAnswer $0 lastBackup
      ${OurWords} 190 90 128 10 ${INK} "$0"
      SendMessage $part ${WM_SETFONT} $boldFont 0
      ${OurWords} 122 108 196 20 ${INK} "All of it stays, unless you choose otherwise on the next page."
    ${elseif} $ok == 1
      ${OurWords} 122 38 196 20 ${INK} "You haven't saved anything in it yet, so only the program is removed."
      ${OurNextButton} "&Remove"
    ${else}
      ${OurWords} 122 38 196 30 ${INK} "The program couldn't say what it keeps here, so your jobs, CV and letters all stay. You can look at them here:"
      ${OurLink} 122 70 196 "${DATA}" un.openData
      ${OurNextButton} "&Remove"
    ${endif}
    Call un.muiPageLoadFullWindow
    nsDialogs::Show
    Call un.muiPageUnloadFullWindow
  FunctionEnd

  Function un.choicesPage
    ${if} $any != 1
      Abort
    ${endif}
    Push "What else should go?"
    Push "The program is removed. Tick only what you want to delete too."
    Call un.ourPage
    StrCpy $9 8
    !insertmacro ourAnswer $0 shared
    ${if} $0 == 1
      ${OurBar} 16 6 21 ${REDBAR}
      ${OurWords} 23 6 293 10 ${RED} "The browser version of Job Hunt uses this data too."
      SendMessage $part ${WM_SETFONT} $boldFont 0
      ${OurWords} 23 17 293 10 ${RED} "What you delete here is gone there as well."
      StrCpy $9 32
    ${endif}
    !insertmacro ourChoice jobs "&Jobs, drafts and application history" $jobsBox $wantJobs
    !insertmacro ourChoice cv "&CV and profile" $cvBox $wantCv
    !insertmacro ourChoice keys "Saved AI &keys, email password and Gmail connection" $keysBox $wantKeys
    StrCpy $keysNote $part
    !insertmacro ourChoice signIns "&Sign-ins in the browser that fills forms" $signBox $wantSign
    IntOp $9 $9 + 1
    ${OurLabel} 16u $9u 300u 1u ""
    Pop $backupLine
    SetCtlColors $backupLine D5D7DE D5D7DE
    ${OurLabel} 16u $9u 2u 14u ""
    Pop $stayBar
    SetCtlColors $stayBar ${GREENBAR} ${GREENBAR}
    IntOp $9 $9 + 2
    ${OurLabel} 23u $9u 293u 10u "Everything stays. Install ${PRODUCT_NAME} again and it carries on where you left off."
    Pop $stayText
    SetCtlColors $stayText ${GREEN} FFFFFF
    IntOp $9 $9 + 3
    ${NSD_CreateCheckBox} 16u $9u 300u 10u "&Make a last backup first"
    Pop $backupBox
    SetCtlColors $backupBox ${INK} FFFFFF
    ${if} $noBackup != 1
      ${NSD_Check} $backupBox
    ${endif}
    IntOp $9 $9 + 10
    !insertmacro ourAnswer $0 backupShort
    ${OurLabel} 26u $9u 290u 9u "Without the saved keys, in $0"
    Pop $backupNote
    ${NSD_AddStyle} $backupNote ${SS_ENDELLIPSIS}
    SetCtlColors $backupNote ${SOFT} FFFFFF
    SendMessage $backupNote ${WM_SETFONT} $smallFont 0
    Call un.showChoices
    ${OurNextButton} "&Remove"
    nsDialogs::Show
  FunctionEnd

  Function un.choice
    Pop $1
    ${if} $1 == $keysBox
      ${NSD_GetState} $keysBox $wantKeys
    ${endif}
    Call un.showChoices
  FunctionEnd

  ; The jobs' file holds the keys, so they go together; and a backup is offered once anything goes.
  Function un.showChoices
    ${NSD_GetState} $jobsBox $wantJobs
    ${NSD_GetState} $cvBox $wantCv
    ${NSD_GetState} $signBox $wantSign
    !insertmacro ourAnswer $0 has_keys
    ${if} $0 == 1
      ${if} $wantJobs == 1
        ${NSD_Check} $keysBox
        EnableWindow $keysBox 0
        ${NSD_SetText} $keysNote "Erased too, because they are in the same file as the jobs"
      ${else}
        EnableWindow $keysBox 1
        ${if} $wantKeys == 1
          ${NSD_Check} $keysBox
        ${else}
          ${NSD_Uncheck} $keysBox
        ${endif}
        !insertmacro ourAnswer $0 about_keys
        ${NSD_SetText} $keysNote "$0"
      ${endif}
    ${endif}
    StrCpy $2 ${SW_HIDE}
    StrCpy $3 ${SW_SHOW}
    ${if} "$wantJobs$wantCv$wantKeys$wantSign" != "0000"
    ${andIf} "$wantJobs$wantCv$wantKeys$wantSign" != "000"
      StrCpy $2 ${SW_SHOW}
      StrCpy $3 ${SW_HIDE}
    ${endif}
    ShowWindow $stayBar $3
    ShowWindow $stayText $3
    !insertmacro ourAnswer $0 has_jobs
    ${if} $0 != 1
      StrCpy $2 ${SW_HIDE}
    ${endif}
    ShowWindow $backupLine $2
    ShowWindow $backupBox $2
    ShowWindow $backupNote $2
  FunctionEnd

  Function un.choicesLeave
    ${NSD_GetState} $backupBox $0
    StrCpy $noBackup 0
    ${if} $0 != ${BST_CHECKED}
      StrCpy $noBackup 1
    ${endif}
  FunctionEnd
!macroend

; Before the program's files go. Without pages, or for an update, your data is never touched.
!macro customUnInstall
  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
    Push "Removing ${PRODUCT_NAME}"
    Push "Your backups are never touched."
    Call un.ourTop
    Push "Removing the program..."
    Call un.ourProgress
    !insertmacro ourAnswer $kept everything
    StrCpy $1 ""
    ${if} $wantJobs == 1
      StrCpy $1 "$1jobs,"
    ${endif}
    ${if} $wantCv == 1
      StrCpy $1 "$1cv,"
    ${endif}
    ${if} $wantKeys == 1
      StrCpy $1 "$1keys,"
    ${endif}
    ${if} $wantSign == 1
      StrCpy $1 "$1signIns,"
    ${endif}
    ${if} $1 != ""
      SetDetailsPrint textonly
      !insertmacro ourAnswer $0 has_jobs
      ${if} $noBackup != 1
      ${andIf} $0 == 1
        backUp:
        DetailPrint "Making a last backup..."
        !insertmacro ourAsk backup ""
        ${if} $ok != 1
          ReadINIStr $0 "$PLUGINSDIR\answer.ini" answer why
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "The last backup couldn't be made, so nothing was deleted.$\r$\n$\r$\n$0$\r$\n$\r$\nCancel leaves everything as it is, the program too." IDRETRY backUp
          SetErrorLevel 1
          Quit
        ${endif}
      ${endif}
      takeOut:
      DetailPrint "Moving what you chose to the Recycle Bin..."
      !insertmacro ourAsk take "$1"
      ${if} $ok != 1
        ReadINIStr $0 "$PLUGINSDIR\answer.ini" answer why
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Your data couldn't be moved to the Recycle Bin.$\r$\n$\r$\n$0$\r$\n$\r$\nCancel stops here, and the program stays." IDRETRY takeOut
        SetErrorLevel 1
        Quit
      ${endif}
      ReadINIStr $deleted "$PLUGINSDIR\answer.ini" answer deleted
      ReadINIStr $kept "$PLUGINSDIR\answer.ini" answer kept
      ReadINIStr $2 "$PLUGINSDIR\answer.ini" answer folder
      ; Only the one new folder the program just made for this.
      StrLen $3 "${DATA}\Deleted from Job Hunt "
      StrCpy $3 $2 $3
      ${if} $2 != ""
      ${andIf} $3 == "${DATA}\Deleted from Job Hunt "
        ; Windows asks first when something is too big for the Recycle Bin.
        System::Call '*(&t${NSIS_MAX_STRLEN} r2) p .r4'
        System::Call '*(p $HWNDPARENT, i 3, p r4, p 0, &i2 0x4454, i 0, p 0, p 0) p .r5'
        System::Call 'shell32::SHFileOperationW(p r5) i .r6'
        System::Free $5
        System::Free $4
        ${if} ${FileExists} "$2\*.*"
          StrCpy $stuck $2
          ReadINIStr $deleted "$PLUGINSDIR\answer.ini" answer deletedWithoutBin
        ${endif}
      ${endif}
      RMDir "${DATA}"
    ${endif}
    DetailPrint "Removing the program..."
    SetDetailsPrint none
  ${endif}
!macroend

!macro customUninstallPage
  UninstPage custom un.donePage "" " "

  Function un.openStuck
    Pop $0
    ExecShell "open" "$stuck"
  FunctionEnd

  Function un.donePage
    Push "${PRODUCT_NAME} is removed"
    Call un.ourBigPage
    ${if} $deleted == ""
      StrCpy $deleted "The program"
    ${endif}
    ${OurWords} 122 38 196 10 ${INK} "Deleted"
    SendMessage $part ${WM_SETFONT} $boldFont 0
    ${OurWords} 122 49 196 20 ${INK} "$deleted"
    StrCpy $9 74
    ${if} $stuck != ""
      ${OurWords} 122 72 196 20 ${RED} "The Recycle Bin didn't take the rest of what you ticked, so it is still on this computer."
      ${OurLink} 122 93 196 "Open its folder" un.openStuck
      StrCpy $9 107
    ${endif}
    ${if} $ok != 1
      StrCpy $kept "Everything the app saved"
    ${endif}
    ${if} $kept != ""
      ${OurLabel} 122u $9u 196u 10u "Kept"
      Pop $part
      SetCtlColors $part ${INK} FFFFFF
      SendMessage $part ${WM_SETFONT} $boldFont 0
      IntOp $9 $9 + 11
      ${OurLabel} 122u $9u 196u 20u "$kept"
      Pop $part
      SetCtlColors $part ${INK} FFFFFF
      IntOp $9 $9 + 20
      ${NSD_CreateLink} 122u $9u 196u 10u "Open its folder"
      Pop $part
      SetCtlColors $part ${LINK} FFFFFF
      ${NSD_OnClick} $part un.openData
      IntOp $9 $9 + 15
    ${endif}
    !insertmacro ourAnswer $0 backupFolder
    ${if} $0 != ""
    ${andIf} ${FileExists} "$0\*.*"
      ${OurLabel} 122u $9u 196u 10u "Backups"
      Pop $part
      SetCtlColors $part ${INK} FFFFFF
      SendMessage $part ${WM_SETFONT} $boldFont 0
      IntOp $9 $9 + 11
      !insertmacro ourAnswer $0 backupShort
      ${OurLabel} 122u $9u 196u 10u "$0"
      Pop $part
      SetCtlColors $part ${INK} FFFFFF
      ${NSD_AddStyle} $part ${SS_PATHELLIPSIS}
      IntOp $9 $9 + 11
      ${NSD_CreateLink} 122u $9u 196u 10u "Open their folder"
      Pop $part
      SetCtlColors $part ${LINK} FFFFFF
      ${NSD_OnClick} $part un.openBackups
    ${endif}
    ${OurNextButton} "&Close"
    !insertmacro ourOnlyButton
    Call un.muiPageLoadFullWindow
    nsDialogs::Show
  FunctionEnd

  ; The usual last page comes after ours: never shown.
  Function un.skipPage
    Abort
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE un.skipPage
!macroend
!endif
