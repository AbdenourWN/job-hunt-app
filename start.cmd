@echo off
rem Job Hunt for Windows: double-click this file, or run "start.cmd --dev" and the other options of start.sh.
rem It runs start.sh in Git Bash, which comes with Git for Windows (drafts need its pdftotext too).
setlocal
cd /d "%~dp0"
set "GITBASH="
if exist "%ProgramFiles%\Git\bin\bash.exe" set "GITBASH=%ProgramFiles%\Git\bin\bash.exe"
if not defined GITBASH if exist "%LocalAppData%\Programs\Git\bin\bash.exe" set "GITBASH=%LocalAppData%\Programs\Git\bin\bash.exe"
if not defined GITBASH if exist "%ProgramFiles(x86)%\Git\bin\bash.exe" set "GITBASH=%ProgramFiles(x86)%\Git\bin\bash.exe"
if not defined GITBASH (
  for /f "delims=" %%G in ('where git.exe 2^>nul') do if not defined GITBASH if exist "%%~dpG..\bin\bash.exe" set "GITBASH=%%~dpG..\bin\bash.exe"
)
if not defined GITBASH (
  echo Job Hunt needs Git for Windows, which brings Git Bash.
  echo Install it with:  winget install Git.Git
  echo or from https://git-scm.com/download/win, then double-click start.cmd again.
  pause
  exit /b 1
)
rem CHERE_INVOKING keeps Git Bash's login shell in this folder instead of your home folder.
set "CHERE_INVOKING=1"
"%GITBASH%" --login -c "./start.sh %*"
if errorlevel 1 pause
endlocal
