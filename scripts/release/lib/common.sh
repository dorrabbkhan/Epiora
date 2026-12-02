#!/usr/bin/env bash
# Shared small helpers for the release checkpoint. This file is meant to
# be sourced; it does not run checks by itself.

first_line() {
  printf '%s\n' "$1" | sed -n '1p'
}

one_line() {
  tr '\n' ' ' <<<"$1" | sed -E 's/[[:space:]]+/ /g; s/^ //; s/ $//'
}

add_dispatch() {
  local cmd="$1" existing
  for existing in "${DISPATCH_CMDS[@]}"; do
    [ "$existing" = "$cmd" ] && return 0
  done
  DISPATCH_CMDS+=("$cmd")
}

# The release title lives in exactly one place: the tables in
# docs/releasing.md ("Release title" in Phase 3, "Title" in the values
# table). The scripts read it from the doc so the printed gh command can
# never drift from the checklist the owner follows.
release_title() {
  local t r
  t="$(grep -oP '^\|\s*Title\s*\|\s*`\K[^`]+' docs/releasing.md | head -n1 || true)"
  r="$(grep -oP '^\|\s*Release title\s*\|\s*`\K[^`]+' docs/releasing.md | head -n1 || true)"
  if [ -n "$t" ] && [ -n "$r" ] && [ "$t" != "$r" ]; then
    echo "docs/releasing.md title rows disagree: '$t' vs '$r'" >&2
    return 1
  fi
  [ -n "$t$r" ] || return 1
  printf '%s\n' "${t:-$r}"
}

release_title_for() { # <tag> — doc title, validated against the version
  local t
  t="$(release_title)" || return 1
  [[ "$t" == "Epiora $1 "* ]] || return 1
  printf '%s\n' "$t"
}

workflow_env_key() {
  tr 'a-z-' 'A-Z_' <<<"$1"
}
