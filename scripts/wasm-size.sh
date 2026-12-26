#!/usr/bin/env bash
# scripts/wasm-size.sh <file.wasm> [limit-bytes] — prints the
# `gzip -9` size in bytes and exits 1 when it exceeds the limit
# (default 409,600 — the engine .wasm budget, spec §5.4, E3). The
# import .wasm gate passes the owner's 573,616 limit (v0.3 Task 17,
# PR #52).
#
# scripts/wasm-size.sh report [root] — prints (never gates) the gzip -9
# sizes of the lazily-loaded modules: epiora-legacy-wasm,
# epiora-lang-wasm, epiora-bridge-wasm, epiora-model-wasm and the mdb
# module. Missing builds are reported, not fatal (v1.1 Task 13).
#
# scripts/wasm-size.sh gate [root] — prints the same sizes and exits 1
# when a module is missing or exceeds its owner-picked budget:
# epiora-legacy-wasm 149,340 bytes, epiora-lang-wasm 257,988 bytes and
# mdb 51,487 bytes (v1.1 Task 19, PR #131); epiora-bridge-wasm 332,507
# bytes and epiora-model-wasm 359,643 bytes (v1.2 Task 18 owner
# decision, PR #163 option B). A missing gated module is a failure.
set -euo pipefail

script_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

gzip_bytes() {
  gzip -9 -c "$1" | wc -c | tr -d ' '
}

module_sizes() {
  local mode="$1"
  local root="$2"
  local fail=0
  local triple name rel limit path bytes
  for triple in \
    "epiora-legacy-wasm crates/epiora-legacy-wasm/pkg/epiora_legacy_wasm_bg.wasm 149340" \
    "epiora-lang-wasm crates/epiora-lang-wasm/pkg/epiora_lang_wasm_bg.wasm 257988" \
    "epiora-bridge-wasm crates/epiora-bridge-wasm/pkg/epiora_bridge_wasm_bg.wasm 332507" \
    "epiora-model-wasm crates/epiora-model-wasm/pkg/epiora_model_wasm_bg.wasm 359643" \
    "mdb app/public/mdb/mdb.wasm 51487"; do
    set -- $triple
    name="$1"
    rel="$2"
    limit="$3"
    path="$root/$rel"
    if [ -f "$path" ]; then
      bytes="$(gzip_bytes "$path")"
      printf '%s: %s\n' "$name" "$bytes"
      if [ "$mode" = gate ] && [ "$limit" -gt 0 ] && [ "$bytes" -gt "$limit" ]; then
        printf 'wasm size gate: %s is %s bytes > %s after gzip -9\n' \
          "$name" "$bytes" "$limit" >&2
        fail=1
      fi
    else
      printf '%s: not built\n' "$name"
      if [ "$mode" = gate ] && [ "$limit" -gt 0 ]; then
        printf 'wasm size gate: %s is not built at %s\n' "$name" "$rel" >&2
        fail=1
      fi
    fi
  done
  return "$fail"
}

case "${1:-}" in
  report)
    module_sizes report "${2:-$script_root}"
    ;;
  gate)
    module_sizes gate "${2:-$script_root}"
    ;;
  *)
    file="${1:?usage: wasm-size.sh <file.wasm> [limit-bytes]|report [root]|gate [root]}"
    limit="${2:-409600}"
    bytes="$(gzip_bytes "$file")"
    echo "$bytes"
    if [ "$bytes" -gt "$limit" ]; then
      echo "wasm size gate: ${bytes} bytes > ${limit} after gzip -9" >&2
      exit 1
    fi
    ;;
esac
