#!/usr/bin/env bash
# Usage: devin.sh <kind: task|review|fix> <version> <task> [extra prompt file]
# Runs a fresh, non-interactive local Devin session; saves prompt + output; prints output.
# Sessions default to .worktrees/<version>-task<task>; REPO=<path> overrides the
# checkout and DEVIN_SHARED_CHECKOUT=1 restores the old shared-checkout behaviour.
# DEVIN_DETACH=1 starts the session detached (setsid nohup), writes <out>.md
# then <out>.rc on exit, prints the .out.md path and returns at once — join
# it with wait-for.sh <out.md> (bounded waits, conductor efficiency plan
# Task 0b). VERIFY the flags below with `devin --help` on your version and
# adjust DEVIN_CMD once.
set -euo pipefail
# The body lives inside main(): bash parses a function completely before it
# runs, so a session that edits devin.sh itself can't corrupt the running
# script mid-read (babelgate v1.5 Task 0a: "devin.sh: line 58: the: command not found").
main() {
  DEVIN_CMD=(devin --sandbox --permission-mode bypass -p)
  SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # Restore messages go to stderr AND the end of the saved output, so a caller that discards
  # stderr still sees them when it reads the .out.md file.
  note() { echo ">>> devin.sh: $*" | tee -a "$OUT" >&2; }
  # app-env.sh prepends one scripts/conductor/bin. Drop every such entry
  # first: if a caller already has a main checkout's and a worktree's bin
  # directory on PATH, the two gh wrappers otherwise call each other forever.
  sanitize_conductor_path() {
    local part
    local -a parts kept=()
    IFS=: read -ra parts <<< "$PATH"
    for part in "${parts[@]}"; do
      case "$part" in
        */scripts/conductor/bin|*/scripts/conductor/bin/) continue ;;
      esac
      kept+=("$part")
    done
    local IFS=:
    export PATH="${kept[*]}"
  }
  # Devin checks its task branch out in the shared checkout and leaves it there. Put the checkout
  # back on the branch it started on, so the conductor and the next session start from there.
  # Only when no tracked file is modified: never discard or carry over a session's work.
  restore_checkout() {
    local now
    now="$(git -C "$REPO_DIR" symbolic-ref --short -q HEAD || git -C "$REPO_DIR" rev-parse HEAD)"
    [ "$now" = "$ORIG" ] && return 0
    if [ -n "$(git -C "$REPO_DIR" status --porcelain --untracked-files=no)" ]; then
      note "left on $now (tracked changes present), not restoring $ORIG"
    elif git -C "$REPO_DIR" checkout -q "$ORIG" 2>/dev/null; then
      note "checkout restored from $now to $ORIG"
    else
      note "could NOT restore $ORIG (left on $now); another worktree probably holds it"
    fi
  }
  # Devin's sandbox can write only inside the checkout: ~/.cache, ~/.npm and
  # ~/.cargo/registry are read-only there, and every session used to lose
  # 10-30 minutes rediscovering that. Point the tools at caches kept in the
  # checkout (excluded in .git/info/exclude) so they persist between sessions.
  devin_caches() {
    local c="$REPO_DIR"
    export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$c/.pw-browsers}"
    export npm_config_cache="${npm_config_cache:-$c/.npm-cache}"
    export CARGO_HOME="${CARGO_HOME:-$c/.cargo-home}"
    export PATH="$c/.local-bin:$HOME/.cargo/bin:$PATH"
    mkdir -p "$PLAYWRIGHT_BROWSERS_PATH" "$npm_config_cache" "$c/.local-bin"
    # Seed the cargo home once with hard links to ~/.cargo/registry (same
    # filesystem: instant, no extra space; cargo never rewrites those files).
    if [ ! -d "$CARGO_HOME/registry" ] && [ -d "$HOME/.cargo/registry" ]; then
      mkdir -p "$CARGO_HOME"
      cp -al "$HOME/.cargo/registry" "$CARGO_HOME/registry" 2>/dev/null \
        || cp -a "$HOME/.cargo/registry" "$CARGO_HOME/registry" || true
    fi
    local ex p
    ex="$(git -C "$c" rev-parse --path-format=absolute --git-common-dir)/info/exclude"
    for p in .pw-browsers/ .npm-cache/ .cargo-home/ .local-bin/; do
      grep -qxF "$p" "$ex" 2>/dev/null || printf '%s\n' "$p" >>"$ex"
    done
  }
  run_devin() {
    set +e
    ( cd "$REPO_DIR" && "${DEVIN_CMD[@]}" --prompt-file "$PROMPT" ) >"$OUT" 2>&1
    SESSION_RC=$?
    set -e
  }
  # Internal: --detached-worker <repo_dir> <orig> <prompt> <out> <restore> —
  # the detached half of a DEVIN_DETACH=1 call; runs the session, restores a
  # shared checkout when asked and writes <out>.rc. Never invoke directly.
  if [ "${1:-}" = "--detached-worker" ]; then
    REPO_DIR="$2"; ORIG="$3"; PROMPT="$4"; OUT="$5"; RESTORE="${6:-0}"
    if [ "$RESTORE" = "1" ]; then trap restore_checkout EXIT; fi
    run_devin
    if [ "$RESTORE" = "1" ]; then
      restore_checkout
      trap - EXIT
    fi
    printf '%s\n' "$SESSION_RC" >"$OUT.rc"
    exit "$SESSION_RC"
  fi
  KIND="$1"; VER="$2"; N="$3"; EXTRA="${4:-}"
  DIR="$HOME/epiora-conductor/${VER}-task${N}"; mkdir -p "$DIR"
  STAMP="$(date +%Y%m%d-%H%M%S)"
  PROMPT="$DIR/${KIND}-${STAMP}.prompt.md"
  if [ -n "$EXTRA" ]; then cp "$EXTRA" "$PROMPT"; else cat > "$PROMPT"; fi
  # build-prompt.sh | devin.sh: when build-prompt.sh fails (unknown version or task) the pipe
  # delivers nothing — never start a session on an empty prompt.
  if [ ! -s "$PROMPT" ]; then
    echo "devin.sh: empty prompt (did build-prompt.sh fail?), not starting a session" >&2
    rm -f "$PROMPT"; exit 2
  fi
  # Devin acts as the epiora-conductor GitHub App, never as the owner.
  sanitize_conductor_path
  # shellcheck disable=SC1091
  source "$SELF_DIR/app-env.sh"
  SCRIPT_ROOT="$(git -C "$SELF_DIR" rev-parse --show-toplevel)"
  RESTORE=0
  if [ -n "${REPO:-}" ]; then
    REPO_DIR="$REPO"
  elif [ "${DEVIN_SHARED_CHECKOUT:-}" = "1" ]; then
    REPO_DIR="$SCRIPT_ROOT"
    RESTORE=1
  else
    REPO_DIR="$("$SELF_DIR/worktree.sh" "$VER" "$N")"
  fi
  ORIG="$(git -C "$REPO_DIR" symbolic-ref --short -q HEAD || git -C "$REPO_DIR" rev-parse HEAD)"
  devin_caches
  OUT="$DIR/${KIND}-${STAMP}.out.md"
  if [ "${DEVIN_DETACH:-}" = "1" ]; then
    # A foreground tool call is capped at ~10 minutes and headless `claude
    # -p` has no t3_background_wait: the session runs detached and
    # wait-for.sh <out.md> joins it (plan Task 0b).
    setsid nohup bash "$SELF_DIR/devin.sh" \
      --detached-worker "$REPO_DIR" "$ORIG" "$PROMPT" "$OUT" "$RESTORE" \
      </dev/null >/dev/null 2>&1 &
    printf '%s\n' "$OUT"
    exit 0
  fi
  if [ "$RESTORE" = "1" ]; then trap restore_checkout EXIT; fi
  run_devin
  if [ "$RESTORE" = "1" ]; then
    restore_checkout
    trap - EXIT
  fi
  printf '%s\n' "$SESSION_RC" >"$OUT.rc"
  # Stdout is only the session's last 30 lines plus its PR_URL:/STOP: lines;
  # the full output stays in the saved .out.md (conductor efficiency plan
  # Task 0a, evidence E5).
  { tail -30 "$OUT"; grep -E '^(PR_URL|STOP):' "$OUT" || true; } | awk '!seen[$0]++'
  exit "$SESSION_RC"
}
main "$@"
