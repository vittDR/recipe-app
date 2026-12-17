#!/bin/bash
# What the Mac app (Dineamite Back Office.app, made by build-app.sh) runs.
# Also usable by hand:
#   launch.sh start           update to the latest main (see update), start the server if it isn't
#                             running (restart it if the update changed the code), then open it in the browser
#   launch.sh update          fast-forward this checkout to origin/main; exit 0 when that changed it
#   launch.sh open            open the running back office in the browser
#   launch.sh stop            stop the server this script started
#   launch.sh status          "running" or "stopped"
#   launch.sh needs-setup     exit 0 when there's no database address yet
#   launch.sh needs-password  exit 0 when the address needs a password the Keychain doesn't have
#   launch.sh current-url     the saved address (with [YOUR-PASSWORD] in place of the password)
#   launch.sh save-url        the Supabase connection string on stdin: saved to .env
#   launch.sh save-password   the database password on stdin: saved to the macOS Keychain
#
# The database password is never written to disk: .env keeps the address with
# [YOUR-PASSWORD] in it, and the password lives in the login Keychain
# (service "dineamite-backoffice"), put into the address when the server starts.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"              # backoffice/
RUN="$APP_DIR/.run"                       # pid and token (git-ignored)
LOG="${BACKOFFICE_LOG:-$HOME/Library/Logs/Dineamite Back Office.log}"
ENV_FILE="$APP_DIR/.env"
SERVICE="dineamite-backoffice"
PLACEHOLDER='[YOUR-PASSWORD]'

fail() { echo "$*" >&2; exit 1; }

env_value() { # env_value NAME: its value in .env, or nothing
  [ -f "$ENV_FILE" ] || return 0
  { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/'
}

PORT="$(env_value PORT)"
PORT="${PORT:-4400}"

# Apps opened from the Finder don't get the PATH of your terminal, so look for
# Node where Homebrew, nvm, Volta, fnm and the official installer put it.
find_node() {
  local candidates=() n
  local from_shell
  from_shell="$("${SHELL:-/bin/zsh}" -lic 'command -v node' </dev/null 2>/dev/null | tail -1 || true)"
  [ -n "$from_shell" ] && candidates+=("$from_shell")
  candidates+=(/opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node")
  while IFS= read -r n; do candidates+=("$n"); done < <(
    ls -d "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node \
      "$HOME"/Library/Application\ Support/fnm/node-versions/*/installation/bin/node 2>/dev/null | sort -rV)
  for n in "${candidates[@]}"; do
    [ -x "$n" ] || continue
    # Needs 22.18+ (runs TypeScript without a build step).
    if "$n" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; then
      echo "$n"
      return 0
    fi
  done
  return 1
}

log() { mkdir -p "$(dirname "$LOG")"; printf '%s\n' "$*" >> "$LOG"; }

# Brings this checkout up to date with origin/main before the server starts, so
# opening the app always runs the latest back office. Exit 0 only when the code
# changed. It never touches work in progress: it only runs on the main branch,
# with no uncommitted changes to tracked files, and only fast-forwards (local
# commits that aren't on origin/main stop it). Turn it off with
# BACKOFFICE_AUTO_UPDATE=0 in .env. Every outcome goes to the log.
update_code() {
  local repo branch before after
  [ "$(env_value BACKOFFICE_AUTO_UPDATE)" = 0 ] && return 1
  command -v git >/dev/null || return 1
  # Without the Command Line Tools, /usr/bin/git opens an install dialog: don't.
  if [ "$(uname)" = Darwin ] && [ "$(command -v git)" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; then
    return 1
  fi
  repo="$(git -C "$APP_DIR" rev-parse --show-toplevel 2>/dev/null)" || return 1
  branch="$(git -C "$repo" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
  if [ "$branch" != main ]; then
    log "update: skipped, the checkout is on ${branch:-a detached HEAD}, not main"
    return 1
  fi
  if [ -n "$(git -C "$repo" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    log "update: skipped, there are uncommitted changes in $repo"
    return 1
  fi
  # No terminal to answer a prompt from, and don't hang when offline.
  if ! GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=5" \
    git -C "$repo" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=10 fetch --quiet origin main >>"$LOG" 2>&1; then
    log "update: skipped, couldn't fetch origin/main (offline?)"
    return 1
  fi
  before="$(git -C "$repo" rev-parse HEAD)"
  if ! git -C "$repo" merge --ff-only --quiet FETCH_HEAD >>"$LOG" 2>&1; then
    log "update: skipped, main has commits that aren't on origin/main (or a file in the way)"
    return 1
  fi
  after="$(git -C "$repo" rev-parse HEAD)"
  [ "$before" != "$after" ] || return 1
  log "update: $(git -C "$repo" rev-list --count "$before..$after") new commit(s) from origin/main, now at $(git -C "$repo" log -1 --format='%h %s')"
}

pid_alive() { [ -f "$RUN/pid" ] && kill -0 "$(cat "$RUN/pid")" 2>/dev/null; }

answering() { curl -s -o /dev/null --max-time 1 "http://localhost:$PORT/" ; }

ref_of() { # the Supabase project ref in an address, or "local"
  local u="$1"
  if [[ "$u" =~ postgres\.([a-z0-9]{20}): ]] || [[ "$u" =~ db\.([a-z0-9]{20})\.supabase\.co ]]; then
    echo "${BASH_REMATCH[1]}"
  else
    echo local
  fi
}

open_browser() {
  local url="http://localhost:$PORT/#token=$(cat "$RUN/token")"
  if command -v open >/dev/null; then open "$url"; else echo "$url"; fi
}

case "${1:-start}" in
  needs-setup)
    url="$(env_value DATABASE_URL)"
    [ -z "$url" ] || [[ "$url" == *'[REGION]'* ]]
    ;;

  save-url)
    IFS= read -r url || true
    url="$(printf '%s' "$url" | tr -d '[:space:]')"
    [[ "$url" == postgres://* || "$url" == postgresql://* ]] || fail "That isn't a postgresql:// address. Copy it from Supabase: Connect › Session pooler."
    # Any password typed into the address goes to the Keychain instead.
    if [[ ! "$url" == *"$PLACEHOLDER"* ]] && [[ "$url" =~ ^(postgres(ql)?://[^:/@]+):([^@]+)@(.*)$ ]]; then
      pw="${BASH_REMATCH[3]}"
      url="${BASH_REMATCH[1]}:$PLACEHOLDER@${BASH_REMATCH[4]}"
      printf '%s' "$pw" | "$0" save-password-raw "$(ref_of "$url")"
    fi
    touch "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    grep -vE '^DATABASE_URL=' "$ENV_FILE" > "$ENV_FILE.tmp" || true
    printf 'DATABASE_URL=%s\n' "$url" >> "$ENV_FILE.tmp"
    mv "$ENV_FILE.tmp" "$ENV_FILE"
    ;;

  save-password|save-password-raw)
    IFS= read -r pw || true
    [ -n "$pw" ] || fail "Empty password."
    ref="${2:-$(ref_of "$(env_value DATABASE_URL)")}"
    # From the address it may still be percent-encoded: store it as typed.
    if [ "$1" = save-password-raw ]; then pw="$(printf '%s' "$pw" | perl -pe 's/%([0-9a-fA-F]{2})/chr(hex($1))/ge')"; fi
    security add-generic-password -U -s "$SERVICE" -a "$ref" -l "Dineamite back office ($ref)" -w "$pw"
    ;;

  current-url)
    url="$(env_value DATABASE_URL)"
    [[ -z "$url" || "$url" == *'[REGION]'* ]] && url='postgresql://'
    # Only ever with the placeholder in it (save-url keeps passwords out of .env).
    echo "$url"
    ;;

  needs-password)
    url="$(env_value DATABASE_URL)"
    [[ "$url" == *"$PLACEHOLDER"* ]] && ! security find-generic-password -s "$SERVICE" -a "$(ref_of "$url")" >/dev/null 2>&1
    ;;

  status)
    if pid_alive; then echo running; else echo stopped; fi
    ;;

  open)
    pid_alive || exec "$0" start
    open_browser
    ;;

  update)
    update_code
    ;;

  start)
    # Update first. If that changed the code, run the new launch.sh from the
    # start, and restart a server still running the old code.
    if [ "${2:-}" != --updated ] && update_code; then exec "$0" start --updated; fi
    if [ "${2:-}" = --updated ] && pid_alive; then "$0" stop; fi
    if pid_alive && answering; then open_browser; exit 0; fi
    NODE="$(find_node)" || fail "Node.js 22.18 or later is needed. Install it from nodejs.org (or: brew install node), then open the app again."
    NPM="$(dirname "$NODE")/npm"
    export PATH="$(dirname "$NODE"):$PATH"
    url="$(env_value DATABASE_URL)"
    [ -n "$url" ] || fail "No database address yet: open the app again to set it up."
    if [[ "$url" == *"$PLACEHOLDER"* ]]; then
      pw="$(security find-generic-password -s "$SERVICE" -a "$(ref_of "$url")" -w 2>/dev/null)" \
        || fail "The database password isn't in the Keychain yet: open the app again to set it up."
      enc="$(printf '%s' "$pw" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(encodeURIComponent(s)))')"
      url="${url/"$PLACEHOLDER"/$enc}"
    fi
    cd "$APP_DIR"
    # Install, or update after a git pull changed the dependencies.
    if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
      "$NPM" ci --no-audit --no-fund >>"$LOG" 2>&1 || fail "npm ci failed: see $LOG"
    fi
    mkdir -p "$RUN" "$(dirname "$LOG")"
    chmod 700 "$RUN"
    if answering; then fail "Something else is already using port $PORT. Set another PORT in backoffice/.env."; fi
    token="$(head -c 18 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=')"
    (umask 077; printf '%s' "$token" > "$RUN/token")
    printf '\n--- %s\n' "$(date)" >> "$LOG"
    DATABASE_URL="$url" BACKOFFICE_TOKEN="$token" PORT="$PORT" \
      nohup "$NODE" --env-file-if-exists=.env server.ts >>"$LOG" 2>&1 </dev/null &
    echo $! > "$RUN/pid"
    for _ in $(seq 1 60); do
      answering && { open_browser; exit 0; }
      pid_alive || break
      sleep 0.5
    done
    # This run's output only: what follows the last "---" line.
    last="$(awk '/^--- /{buf=""; next} NF{buf=buf $0 " "} END{print buf}' "$LOG" | sed 's/Open: http[^ ]*//')"
    "$0" stop >/dev/null 2>&1 || true
    fail "The back office didn't start: ${last:-no output}. Full log: $LOG"
    ;;

  stop)
    if pid_alive; then
      pid="$(cat "$RUN/pid")"
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$RUN/pid" "$RUN/token"
    ;;

  *)
    fail "Usage: launch.sh start|open|stop|status|update"
    ;;
esac
