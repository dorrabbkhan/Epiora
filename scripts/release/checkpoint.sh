#!/usr/bin/env bash
# Pre-release checkpoint (docs/releasing.md, Phase 1). Read-only by
# default: it never creates a tag or release, never pushes, never uploads,
# never changes GitHub or Netlify settings. The explicit --dispatch flag
# only starts the missing workflow runs named in the report.
#
#   scripts/release/checkpoint.sh [--versions-only] [--dispatch] [--no-net] <version>
#
# --versions-only checks the version fields only (used by tests). --no-net
# skips the live preview HTTP probe; GitHub evidence is still read through
# gh. Writes target/release/v<version>/checkpoint.md, release-notes.md and
# ci.env. Exit 0 = no FAIL (MANUAL items still need you); exit 1 = at
# least one FAIL; exit 2 = usage or a missing tool.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB_DIR="$SCRIPT_DIR/lib"
cd "$(git rev-parse --show-toplevel)" || exit 2

usage() {
  echo "usage: $0 [--versions-only] [--dispatch] [--no-net] <version>   e.g. $0 1.1.0" >&2
}

MODE=full
DISPATCH=0
NO_NET=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --versions-only) MODE=versions; shift ;;
    --dispatch) DISPATCH=1; shift ;;
    --no-net) NO_NET=1; shift ;;
    --) shift; break ;;
    -*) usage; exit 2 ;;
    *) break ;;
  esac
done
V="${1:-}"
if [ "$#" -ne 1 ] || ! [[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  usage
  exit 2
fi

TAG="v$V"
MM="${V%.*}"   # 1.1.0 -> 1.1
OUT="target/release/$TAG"
mkdir -p "$OUT"
REPORT="$OUT/checkpoint.md"
ROWS="$REPORT.rows"
: > "$ROWS"
for t in gh jq python3 git sha256sum; do
  command -v "$t" >/dev/null || { echo "missing tool: $t" >&2; exit 2; }
done

# shellcheck source=scripts/release/lib/common.sh
. "$LIB_DIR/common.sh"
# shellcheck source=scripts/release/lib/ci.sh
. "$LIB_DIR/ci.sh"
# shellcheck source=scripts/release/lib/release-checks.sh
. "$LIB_DIR/release-checks.sh"
# shellcheck source=scripts/release/lib/report.sh
. "$LIB_DIR/report.sh"

fails=0
warns=0
manuals=0
row() { # status, check, detail
  printf '| %s | %s | %s |\n' "$1" "$2" "${3//|/\\|}" >> "$ROWS"
  printf '%-7s %s — %s\n' "$1" "$2" "$3"
}
pass()   { row PASS "$1" "$2"; }
fail()   { row FAIL "$1" "$2"; fails=$((fails + 1)); }
warn()   { row WARN "$1" "$2"; warns=$((warns + 1)); }
manual() { row MANUAL "$1" "$2"; manuals=$((manuals + 1)); }
info()   { row INFO "$1" "$2"; }

declare -A RUN_OF SHA_OF URL_OF
declare -a DISPATCH_CMDS=()
PERF_TABLE=""
PERF_FAILED=""
PERF_SIZES=""
PERF_NOTES=""
PERF_JOB_URL=""
PERF_JOB_ID=""
VAL="docs/validation/v$MM.md"

echo "== Epiora release checkpoint $TAG"

# --- B. Versions (this whole section is --versions-only mode) -------------
ws_version() {
  python3 - "$1" <<'EOF'
import re
import sys

s = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'\[workspace\.package\][^\[]*?^version\s*=\s*"([^"]+)"', s, re.M | re.S)
print(m.group(1) if m else '?')
EOF
}
app_v="$(jq -r .version app/package.json)"
lock_v="$(jq -r '.version' app/package-lock.json)"
lock_root_v="$(jq -r '.packages[""].version' app/package-lock.json)"
tauri_v="$(jq -r .version app/src-tauri/tauri.conf.json)"
tauri_cargo_v="$(ws_version app/src-tauri/Cargo.toml)"
engine_v="$(ws_version Cargo.toml)"
bad=""
for pair in "app/package.json=$app_v" "app/package-lock.json=$lock_v" "app/package-lock.json-root=$lock_root_v" \
            "app/src-tauri/tauri.conf.json=$tauri_v" "app/src-tauri/Cargo.toml=$tauri_cargo_v"; do
  [ "${pair##*=}" = "$V" ] || bad="$bad ${pair}"
done
if [ -z "$bad" ]; then
  pass "app version" "all app version fields are $V"
else
  fail "app version" "expected $V:$bad"
fi
info "engine version" "Cargo.toml workspace = $engine_v (stamped into receipts; independent of the app version — do not bump for a release, it changes golden receipts)"

if [ "$MODE" = versions ]; then
  echo "Summary (versions only): $fails FAIL, $warns WARN, $manuals MANUAL"
  [ "$fails" -eq 0 ]
  exit
fi

python3 -c 'import yaml' 2>/dev/null || { echo "missing python3 yaml module (pip install pyyaml)" >&2; exit 2; }
if ! REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null)"; then
  echo "gh repo view failed; cannot identify the repository" >&2
  exit 2
fi

# --- A. Local repository --------------------------------------------------
branch="$(git branch --show-current)"
if [ "$branch" = main ]; then
  pass "on main" "branch main"
else
  fail "on main" "current branch is '$branch'; run: git checkout main"
fi
if git diff --quiet && git diff --cached --quiet; then
  pass "clean tree" "no tracked changes"
else
  fail "clean tree" "tracked changes present; commit or stash them"
fi
fetch_out="$(git fetch -q origin main 2>&1)" \
  || fail "fetch" "git fetch origin main failed: ${fetch_out%%$'\n'*}"
HEAD_SHA="$(git rev-parse HEAD 2>/dev/null)"
ORIGIN_SHA="$(git rev-parse origin/main 2>/dev/null)"
if [ -n "$HEAD_SHA" ] && [ -n "$ORIGIN_SHA" ] && [ "$HEAD_SHA" = "$ORIGIN_SHA" ]; then
  pass "up to date" "HEAD = origin/main = ${HEAD_SHA:0:7}"
else
  fail "up to date" "HEAD ${HEAD_SHA:0:7} != origin/main ${ORIGIN_SHA:0:7}; run: git pull --ff-only"
fi

# --- C. Tag and release ---------------------------------------------------
# Every remote lookup fails CLOSED: an API/command error is a FAIL row
# carrying the error (or a WARN on an advisory row), never a silent PASS.
if ! tags="$(git ls-remote --tags origin "refs/tags/$TAG" 2>&1)"; then
  fail "tag free" "git ls-remote failed: ${tags%%$'\n'*}"
elif [ -n "$tags" ]; then
  fail "tag free" "tag $TAG already exists on origin"
else
  pass "tag free" "no $TAG tag on origin yet"
fi
if rel="$(gh api "repos/$REPO/releases/tags/$TAG" 2>&1)"; then
  fail "release free" "a published GitHub release for $TAG already exists"
elif grep -q 'HTTP 404' <<<"$rel"; then
  pass "release free" "no published GitHub release for $TAG yet"
else
  fail "release free" "gh api releases/tags/$TAG failed: ${rel%%$'\n'*}"
fi
if drafts="$(gh api --paginate "repos/$REPO/releases" -q '.[] | select(.draft and .tag_name == "'"$TAG"'") | .id' 2>&1)"; then
  grep -q . <<<"$drafts" && warn "draft" "a draft release for $TAG already exists — reuse it or delete it"
else
  fail "draft" "gh api releases failed: ${drafts%%$'\n'*}"
fi
if rsp="$(gh api --paginate "repos/$REPO/rulesets" -q '[.[] | select(.target == "tag" and .enforcement == "active")] | length' 2>&1)"; then
  rs="$(awk '{s+=$1} END{print s+0}' <<<"$rsp")"
  if [ "$rs" -ge 1 ]; then
    info "tag ruleset" "an active tag ruleset protects refs/tags/v* (creation/update/deletion)"
    manual "tag bypass" "Settings → Rules → Rulesets → 'release tags' → Bypass list must include you (e.g. Repository admin), or publishing $TAG is refused"
  else
    warn "tag ruleset" "no active tag ruleset found — release tags are unprotected"
  fi
else
  fail "tag ruleset" "gh api rulesets failed: ${rsp%%$'\n'*}"
fi
if RT="$(release_title_for "$TAG")"; then
  pass "release title" "docs/releasing.md: $RT"
else
  fail "release title" "docs/releasing.md has no '| Title |' row starting with 'Epiora $TAG '"
fi

# --- D. Merged work --------------------------------------------------------
if open_prs="$(gh pr list --state open --limit 200 --json number,title -q '.[] | "#\(.number) \(.title)"' 2>&1)"; then
  gated="$(grep -iE 'owner (gate|review)' <<<"$open_prs" || true)"
  if [ -n "$gated" ]; then
    fail "owner gates merged" "open gated PRs: $(tr '\n' ';' <<<"$gated")"
  else
    pass "owner gates merged" "no open [OWNER GATE]/[OWNER REVIEW] PR"
  fi
  others="$(grep -viE 'owner (gate|review)' <<<"$open_prs" | grep -v '^$' || true)"
  [ -z "$others" ] || warn "open PRs" "still open (release ships without them): $(tr '\n' ';' <<<"$others")"
else
  fail "owner gates merged" "gh pr list failed: ${open_prs%%$'\n'*}"
fi
if [ -f "$VAL" ]; then
  pass "validation report" "$VAL present"
else
  fail "validation report" "$VAL missing (closing task not merged?)"
fi
if python3 "$LIB_DIR/notes.py" closing-record "$MM" docs/decisions.md >/dev/null 2>&1; then
  pass "closing record" "decisions.md has a v$MM closing entry"
else
  fail "closing record" "no '### v$MM close' or '### v$MM Task N — v$MM closed' entry in docs/decisions.md"
fi

# --- E. CI evidence ---------------------------------------------------------
# Push-on-main workflows use the v1.0 rule: latest completed main push run
# green, on an ancestor of HEAD, and no filtered path changed since it.
for wf in app desktop import engine spikes fixtures r-export; do
  check_push_ci "$wf"
done

# Dispatch/scheduled workflows with path filters. legacy.yml has only a
# pull_request filter; legacy-golden.yml pushes on v1.1/**, so release
# evidence deliberately accepts the newest completed run on any branch.
for wf in legacy legacy-golden; do
  check_path_filtered_ci "$wf" fail
done

# Advisory reference and fuzz runs have no path filters: the newest
# completed main run is evidence, with fixed staleness budgets.
check_advisory_ci ei7 35
check_advisory_ci openepi 35
check_advisory_ci fuzz-nightly 8

collect_perf_summary
check_desktop_artifacts
check_validation_report
check_perf_coverage
check_release_preview
check_netlify
check_issues_dependabot
check_readme_status
check_release_notes_file

# --- F. Owner-only manual checks --------------------------------------------
manual "browser — core" "docs/releasing.md Phase 2 section 'browser — core'"
manual "browser — legacy and programs" "docs/releasing.md Phase 2 section 'browser — legacy and programs'"
manual "desktop" "docs/releasing.md Phase 2 section 'desktop'"
manual "SQL Server (desktop)" "docs/releasing.md Phase 2 section 'SQL Server (desktop)'"

# --- Outputs: ci.env, checkpoint.md, release-notes.md ------------------------
BLOB="https://github.com/$REPO/blob/$HEAD_SHA"
if ! write_release_notes; then
  fail "release notes render" "could not write $OUT/release-notes.md"
fi
write_ci_env
write_checkpoint_report

echo
echo "wrote $REPORT and $OUT/release-notes.md (and $OUT/ci.env)"
echo "Summary: $fails FAIL, $warns WARN, $manuals MANUAL"
finish_dispatch
[ "$fails" -eq 0 ]
