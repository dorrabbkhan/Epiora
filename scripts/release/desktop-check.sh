#!/usr/bin/env bash
# Owner-run desktop verification (docs/releasing.md, Phase 2). Read-only:
# verifies downloaded bundle hashes and checks that the local Epiora store
# is not a plaintext SQLite database. It never modifies anything.
#
#   scripts/release/desktop-check.sh <version>
set -uo pipefail

if [ "$#" -ne 1 ] || ! [[ "${1:-}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "usage: $0 <version>   e.g. $0 1.1.0" >&2
  exit 2
fi
V="$1"
TAG="v$V"
cd "$(git rev-parse --show-toplevel)" || exit 2
command -v python3 >/dev/null || { echo "missing tool: python3" >&2; exit 2; }
command -v sha256sum >/dev/null || { echo "missing tool: sha256sum" >&2; exit 2; }

fails=0
passes=0
skips=0
row() {
  printf '%-7s %s — %s\n' "$1" "$2" "$3"
  case "$1" in
    PASS) passes=$((passes + 1)) ;;
    FAIL) fails=$((fails + 1)) ;;
    SKIP) skips=$((skips + 1)) ;;
  esac
}

UP="target/release/$TAG/upload"
if [ -f "$UP/SHA256SUMS.txt" ]; then
  sums_out="$(cd "$UP" && sha256sum -c SHA256SUMS.txt 2>&1)"
  if [ "$?" -eq 0 ]; then
    row PASS "download hashes" "SHA256SUMS.txt verifies in $UP"
  else
    bad="$(grep -m3 'FAILED' <<<"$sums_out" || true)"
    [ -n "$bad" ] || bad="$(head -n3 <<<"$sums_out")"
    row FAIL "download hashes" "SHA256SUMS.txt does not verify: $(tr '\n' ' ' <<<"$bad")"
  fi
else
  row SKIP "download hashes" "no $UP/SHA256SUMS.txt"
fi

case "$(uname -s)" in
  Linux*) store="${XDG_DATA_HOME:-$HOME/.local/share}/org.epiora.app/epiora.db" ;;
  Darwin*) store="$HOME/Library/Application Support/org.epiora.app/epiora.db" ;;
  *) store="" ;;
esac

if [ -z "$store" ]; then
  row SKIP "encrypted store" "unsupported OS for this script; on Windows check that the first 16 bytes of %APPDATA%\\org.epiora.app\\epiora.db are not 'SQLite format 3'"
elif [ ! -f "$store" ]; then
  row SKIP "encrypted store" "$store absent — start the app and import a file first"
else
  python3 - "$store" <<'PY'
import sys

try:
    data = open(sys.argv[1], "rb").read(16)
except OSError:
    sys.exit(2)
sys.exit(0 if data == b"SQLite format 3\x00" else 1)
PY
  header_status="$?"
  case "$header_status" in
    0) row FAIL "encrypted store" "$store is plaintext SQLite (first 16 bytes are 'SQLite format 3\\0')" ;;
    1) row PASS "encrypted store" "$store is present and not plaintext SQLite — encrypted at rest" ;;
    *) row FAIL "encrypted store" "$store exists but its first 16 bytes could not be read" ;;
  esac
fi

echo "Summary: $passes PASS, $skips SKIP, $fails FAIL"
[ "$fails" -eq 0 ]
