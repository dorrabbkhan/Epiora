#!/usr/bin/env bash
# Usage: worktree.sh <version> <task>
#        worktree.sh --remove <version> <task>
# Ensures <main-checkout>/.worktrees/<version>-task<task> exists and prints
# its absolute path as the only stdout line. Removal never uses --force.
set -euo pipefail

usage() {
  echo "usage: worktree.sh <version> <task> | worktree.sh --remove <version> <task>" >&2
  exit 2
}

REMOVE=0
case "${1:-}" in
  --remove)
    REMOVE=1
    [ "$#" -eq 3 ] || usage
    VER="$2"; TASK="$3"
    ;;
  *)
    [ "$#" -eq 2 ] || usage
    VER="$1"; TASK="$2"
    ;;
esac

case "$VER" in ""|*[!A-Za-z0-9._-]*) usage ;; esac
case "$TASK" in ""|*[!A-Za-z0-9._-]*) usage ;; esac

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The first `git worktree list` entry is the main worktree even when this
# copy of the script is itself inside a linked worktree.
ROOT="$(git -C "$HERE" worktree list --porcelain | awk '/^worktree / { print substr($0, 10); exit }')"
[ -n "$ROOT" ] || { echo "worktree.sh: no main worktree found" >&2; exit 1; }
WT="$ROOT/.worktrees/$VER-task$TASK"

exclude() {
  local ex pattern
  ex="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir)/info/exclude"
  mkdir -p "$(dirname "$ex")"
  for pattern in .worktrees/ .cargo-home/ .npm-cache/ .pw-browsers/ .local-bin/; do
    grep -qxF "$pattern" "$ex" 2>/dev/null || printf '%s\n' "$pattern" >>"$ex"
  done
}

registered_entry() {
  git -C "$ROOT" worktree list --porcelain | grep -qFx "worktree $WT"
}

registered() {
  registered_entry && [ -d "$WT" ]
}

seed_caches() {
  local name src dst
  for name in .cargo-home .npm-cache .pw-browsers .local-bin; do
    src="$ROOT/$name"; dst="$WT/$name"
    [ -d "$src" ] || continue
    [ ! -e "$dst" ] && [ ! -L "$dst" ] || continue
    cp -al "$src" "$dst" 2>/dev/null || cp -a "$src" "$dst"
  done
}

if [ "$REMOVE" -eq 1 ]; then
  if ! registered; then
    echo "worktree.sh: no registered worktree at $WT" >&2
    exit 1
  fi
  if [ -n "$(git -C "$WT" status --porcelain --untracked-files=no)" ]; then
    echo "worktree.sh: refusing to remove $WT: uncommitted tracked changes" >&2
    exit 3
  fi
  git -C "$ROOT" worktree remove "$WT"
  git -C "$ROOT" worktree prune
  exit 0
fi

exclude
if ! registered; then
  mkdir -p "$ROOT/.worktrees"
  LOCK="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir)/epiora-worktree.lock"
  (
    flock -x 9
    if registered_entry && [ ! -d "$WT" ]; then
      git -C "$ROOT" worktree prune
    fi
    if ! registered; then
      git -C "$ROOT" fetch origin main >/dev/null
      git -C "$ROOT" worktree add --detach "$WT" origin/main >/dev/null
    fi
  ) 9>"$LOCK"
fi
seed_caches
printf '%s\n' "$WT"
