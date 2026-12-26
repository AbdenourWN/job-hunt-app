#!/usr/bin/env bash
# Job Hunt: gets everything ready and runs the app, then opens it in your browser.
#
#   ./start.sh              the fast version (built once, built again only when the code changed)
#   ./start.sh --dev        the development version: pages reload as the code changes
#   ./start.sh --port 3100  another port, when 3000 is taken
#   ./start.sh --no-open    don't open the browser
#   ./start.sh --rebuild    build the fast version again even if nothing changed
#
# Works in Git Bash on Windows, and on Linux. Ctrl+C stops the app.
# Every step is safe to run again: it only does what isn't done yet.
# As the app gains things to set up, their steps go here.

set -euo pipefail
cd "$(dirname "$0")"

# Next.js sends usage statistics to its maker unless told not to.
export NEXT_TELEMETRY_DISABLED=1

PORT="${PORT:-3000}"
MODE="fast"
OPEN=1
REBUILD=0
NEED_NODE=22

while [ $# -gt 0 ]; do
  case "$1" in
    --dev) MODE="dev" ;;
    --port) PORT="${2:?--port needs a number}"; shift ;;
    --port=*) PORT="${1#*=}" ;;
    --no-open) OPEN=0 ;;
    --rebuild) REBUILD=1 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (see ./start.sh --help)"; exit 1 ;;
  esac
  shift
done

# ---- how it talks -------------------------------------------------------------------------------
if [ -t 1 ]; then B=$'\e[1m'; DIM=$'\e[2m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; C=$'\e[36m'; X=$'\e[0m'; else B=""; DIM=""; G=""; Y=""; R=""; C=""; X=""; fi
step() { printf '%s==>%s %s%s%s\n' "$C" "$X" "$B" "$1" "$X"; }
ok()   { printf '    %s✓%s %s\n' "$G" "$X" "$1"; }
warn() { printf '    %s!%s %s\n' "$Y" "$X" "$1"; }
fail() { printf '    %s✗ %s%s\n' "$R" "$1" "$X"; exit 1; }

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) OS="windows" ;;
  *) if grep -qi microsoft /proc/version 2>/dev/null; then OS="wsl"; else OS="linux"; fi ;;
esac

printf '\n%sJob Hunt%s %s(%s version, port %s)%s\n\n' "$B" "$X" "$DIM" "$MODE" "$PORT" "$X"

# ---- 1. Node.js -----------------------------------------------------------------------------------
step "Node.js"
how_to_get_node() {
  case "$OS" in
    windows) echo "      winget install OpenJS.NodeJS.LTS   (or the installer from https://nodejs.org)" ;;
    *)       echo "      the installer or package from https://nodejs.org, or nvm: nvm install --lts" ;;
  esac
  echo "    Then open a new terminal and run ./start.sh again."
}
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '    %s✗ Node.js %s or newer is needed and isn'"'"'t installed.%s\n' "$R" "$NEED_NODE" "$X"
  how_to_get_node
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt "$NEED_NODE" ]; then
  printf '    %s✗ Node.js %s is too old: %s or newer is needed.%s\n' "$R" "$(node --version)" "$NEED_NODE" "$X"
  how_to_get_node
  exit 1
fi
ok "Node.js $(node --version)"

# ---- 2. Packages ----------------------------------------------------------------------------------
step "Packages"
if [ ! -d node_modules ] || [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "    Installing the app's packages (the first time takes a few minutes)…"
  npm ci --no-audit --no-fund --loglevel=error || fail "Installing the packages failed: see the messages above."
  ok "Installed"
else
  ok "Up to date"
fi

# ---- 3. The port ----------------------------------------------------------------------------------
step "Port $PORT"
URL="http://127.0.0.1:$PORT"
port_free() { node -e 'const s=require("net").createServer();s.once("error",()=>process.exit(1));s.listen(+process.argv[1],"127.0.0.1",()=>s.close(()=>process.exit(0)))' "$1"; }
is_job_hunt() { node -e 'fetch(process.argv[1]+"/api/runs",{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "$1"; }

open_browser() {
  [ "$OPEN" = 1 ] || return 0
  case "$OS" in
    windows) cmd.exe //c start "" "$1" >/dev/null 2>&1 ;;
    wsl)     (command -v wslview >/dev/null && wslview "$1") || cmd.exe /c start "" "$1" >/dev/null 2>&1 ;;
    *)       (command -v xdg-open >/dev/null && xdg-open "$1" >/dev/null 2>&1) || echo "    Open $1 in your browser." ;;
  esac
}

if ! port_free "$PORT"; then
  if is_job_hunt "$URL"; then
    ok "Job Hunt is already running at $URL"
    open_browser "$URL"
    exit 0
  fi
  printf '    %s✗ Port %s is taken by another program%s' "$R" "$PORT" "$X"
  [ "$OS" = "windows" ] && printf ' %s(or Windows reserved it: netsh interface ipv4 show excludedportrange protocol=tcp)%s' "$DIM" "$X"
  printf '\n    Try another: ./start.sh --port 3100\n'
  exit 1
fi
ok "Free"

# ---- 4. Your folders and the database -------------------------------------------------------------
step "Your data"
mkdir -p data
where="$(npx --no-install tsx scripts/data-folder.ts)" || fail "Your data can't be used: see the message above."
offered="$(printf '%s\n' "$where" | sed -n 's/^offer //p')"
if [ -n "$offered" ] && [ -t 0 ]; then
  printf '    The desktop version has its data on this computer: %s\n' "$offered"
  printf '    Use the same jobs, drafts and CV here? [Y/n] '
  read -r answer || answer="n"
  case "$answer" in
    [nN]*) ;;
    *) where="$(npx --no-install tsx scripts/data-folder.ts use)" || fail "Your data can't be used: see the message above." ;;
  esac
fi
DATA_HOME="$(printf '%s\n' "$where" | sed -n 's/^home //p')"
mkdir -p "$DATA_HOME/private"
ok "In $DATA_HOME: data/ holds the database, private/ your profile (git never uploads either)"
npx --no-install tsx src/db/migrate.ts >/dev/null || fail "Job Hunt can't start: see the message above."
ok "Database ready"
for f in profile.md cv.json; do
  [ -f "$DATA_HOME/private/$f" ] || warn "private/$f is missing: the setup page will help you import your resume or fill it in."
done

# ---- 5. An AI -------------------------------------------------------------------------------------
step "AI"
found_ai=0
if command -v claude >/dev/null 2>&1; then ok "Claude Code found"; found_ai=1; fi
if command -v codex >/dev/null 2>&1; then ok "Codex found"; found_ai=1; fi
if command -v agy >/dev/null 2>&1 || [ -x "$HOME/.local/bin/agy" ] || [ -x "${LOCALAPPDATA:-/none}/agy/bin/agy.exe" ]; then ok "Antigravity found"; found_ai=1; fi
[ "$found_ai" = 1 ] || warn "Claude Code, Codex and Antigravity aren't installed. You can add OpenRouter, Gemini or a local model in Settings → AI."

# ---- 6. A browser for filling forms ----------------------------------------------------------------
step "Browser"
browsers="$(npx --no-install tsx scripts/find-browser.ts 2>/dev/null || true)"
found_names="$(printf '%s\n' "$browsers" | sed -n 's/^found //p' | paste -sd ',' - | sed 's/,/, /g')"
default_name="$(printf '%s\n' "$browsers" | sed -n 's/^default //p')"
other_default="$(printf '%s\n' "$browsers" | sed -n 's/^default-other //p')"
if [ -n "$found_names" ]; then
  ok "Found: $found_names${default_name:+ (your default: $default_name)}"
  [ -n "$other_default" ] && warn "Your default browser ($other_default) can't fill forms: the app uses one of the above. Change it in Settings → Browser."
else
  warn "No Chromium-based browser found: forms are filled in Brave, Chrome, Edge, Vivaldi, Opera or Chromium (not Firefox or Safari). Everything else works without one."
fi

# ---- 7. The PDF maker for drafts ----------------------------------------------------------------------
step "PDF maker"
tectonic="tools/tectonic"
[ "$OS" = "windows" ] && tectonic="tools/tectonic.exe"
if [ ! -f "$tectonic" ] && [ -t 0 ]; then
  printf '    Drafts need Tectonic to make the CV and letter PDFs: one free program file, kept in this folder.\n'
  printf '    Download it from its official GitHub page (10 to 21 MB)? [Y/n] '
  read -r answer || answer="n"
  case "$answer" in
    [nN]*) ;;
    *) node scripts/get-tectonic.mjs | sed 's/^/    /' || true ;;
  esac
fi
if [ -f "$tectonic" ]; then
  ok "Tectonic is here"
else
  warn "No Tectonic: drafts can't make PDFs; everything else works. To get it: npm run get-tectonic"
fi

# ---- 8. Build (the fast version only) ------------------------------------------------------------
if [ "$MODE" = "fast" ]; then
  step "Build"
  changed=""
  if [ "$REBUILD" = 1 ] || [ ! -f .next/BUILD_ID ]; then
    changed="yes"
  else
    changed="$(find src public drizzle package-lock.json next.config.ts tsconfig.json -newer .next/BUILD_ID -type f 2>/dev/null | head -n 1 || true)"
  fi
  if [ -n "$changed" ]; then
    echo "    Building the app (about a minute)…"
    npx --no-install next build >data/last-build.log 2>&1 || { tail -n 30 data/last-build.log; fail "The build failed: the whole log is in data/last-build.log."; }
    ok "Built"
  else
    ok "Up to date"
  fi
fi

# ---- 9. Run ---------------------------------------------------------------------------------------
step "Starting"
export JOB_HUNT_URL="$URL"
if [ "$MODE" = "dev" ]; then
  WEB="next dev -H 127.0.0.1 -p $PORT"
  WORKER="tsx watch src/worker/index.ts"
else
  WEB="next start -H 127.0.0.1 -p $PORT"
  WORKER="tsx src/worker/index.ts"
fi

# Opens the browser once the screens answer, while the app runs in front.
(
  for _ in $(seq 1 240); do
    if is_job_hunt "$URL"; then
      printf '\n%s==> Job Hunt is ready at %s%s  %s(Ctrl+C stops it)%s\n\n' "$G" "$URL" "$X" "$DIM" "$X"
      open_browser "$URL"
      exit 0
    fi
    sleep 0.5
  done
  printf '\n%s! The screens didn'"'"'t answer within 2 minutes: see the messages above.%s\n' "$Y" "$X"
) &
WAITER=$!
trap 'kill "$WAITER" 2>/dev/null || true' EXIT

npx --no-install concurrently -n web,worker -c blue,magenta --kill-others "$WEB" "$WORKER"
