#!/usr/bin/env bats
# scripts/wasm-size.sh enforces the spec §5.4 size budget (E3): the
# optimised engine .wasm must be ≤ 409,600 bytes after `gzip -9`.

REPO="$BATS_TEST_DIRNAME/../.."

@test "a 1 KB wasm file passes and prints its size" {
  head -c 1024 /dev/zero > "$BATS_TEST_TMPDIR/small.wasm"
  run "$REPO/scripts/wasm-size.sh" "$BATS_TEST_TMPDIR/small.wasm"
  [ "$status" -eq 0 ]
  # The printed size is the gzip -9 byte count — a bare integer.
  [[ "$output" =~ ^[0-9]+$ ]]
  [ "$output" -gt 0 ]
  [ "$output" -le 409600 ]
}

@test "a 500 KB random wasm file fails" {
  head -c 512000 /dev/urandom > "$BATS_TEST_TMPDIR/big.wasm"
  run "$REPO/scripts/wasm-size.sh" "$BATS_TEST_TMPDIR/big.wasm"
  [ "$status" -eq 1 ]
}

write_incompressible() {
  python3 - "$1" "$2" <<'PYTHON'
import hashlib
import sys

n = int(sys.argv[1])
out = bytearray()
counter = 0
while len(out) < n:
    out.extend(hashlib.sha256(f"wasm-size-gate-{counter}".encode()).digest())
    counter += 1
with open(sys.argv[2], "wb") as f:
    f.write(out[:n])
PYTHON
}

make_module_tree() {
  root="$1"
  mkdir -p \
    "$root/crates/epiora-legacy-wasm/pkg" \
    "$root/crates/epiora-lang-wasm/pkg" \
    "$root/crates/epiora-bridge-wasm/pkg" \
    "$root/crates/epiora-model-wasm/pkg" \
    "$root/app/public/mdb"
  head -c 1024 /dev/zero > "$root/crates/epiora-legacy-wasm/pkg/epiora_legacy_wasm_bg.wasm"
  head -c 1024 /dev/zero > "$root/crates/epiora-lang-wasm/pkg/epiora_lang_wasm_bg.wasm"
  head -c 1024 /dev/zero > "$root/crates/epiora-bridge-wasm/pkg/epiora_bridge_wasm_bg.wasm"
  head -c 1024 /dev/zero > "$root/crates/epiora-model-wasm/pkg/epiora_model_wasm_bg.wasm"
  head -c 1024 /dev/zero > "$root/app/public/mdb/mdb.wasm"
}

@test "gate_fails_above_threshold" {
  cases=(
    "epiora-legacy-wasm crates/epiora-legacy-wasm/pkg/epiora_legacy_wasm_bg.wasm 149340"
    "epiora-lang-wasm crates/epiora-lang-wasm/pkg/epiora_lang_wasm_bg.wasm 257988"
    "epiora-bridge-wasm crates/epiora-bridge-wasm/pkg/epiora_bridge_wasm_bg.wasm 332507"
    "epiora-model-wasm crates/epiora-model-wasm/pkg/epiora_model_wasm_bg.wasm 359643"
    "mdb app/public/mdb/mdb.wasm 51487"
  )
  for case in "${cases[@]}"; do
    read -r name rel limit <<< "$case"
    root="$BATS_TEST_TMPDIR/tree-$name"
    make_module_tree "$root"
    write_incompressible "$((limit + 128))" "$root/$rel"

    run "$REPO/scripts/wasm-size.sh" gate "$root"
    [ "$status" -eq 1 ]
    [[ "$output" == *"wasm size gate: $name is "* ]]
    [[ "$output" == *"bytes > $limit after gzip -9"* ]]
  done
}

@test "gate passes modules at or below the owner budgets" {
  root="$BATS_TEST_TMPDIR/tree-pass"
  make_module_tree "$root"
  run "$REPO/scripts/wasm-size.sh" gate "$root"
  [ "$status" -eq 0 ]
  [[ "$output" == *"epiora-legacy-wasm: "* ]]
  [[ "$output" == *"epiora-lang-wasm: "* ]]
  [[ "$output" == *"epiora-bridge-wasm: "* ]]
  [[ "$output" == *"epiora-model-wasm: "* ]]
  [[ "$output" == *"mdb: "* ]]
}

@test "gate fails when any gated module is missing" {
  cases=(
    "epiora-legacy-wasm crates/epiora-legacy-wasm/pkg/epiora_legacy_wasm_bg.wasm"
    "epiora-lang-wasm crates/epiora-lang-wasm/pkg/epiora_lang_wasm_bg.wasm"
    "epiora-bridge-wasm crates/epiora-bridge-wasm/pkg/epiora_bridge_wasm_bg.wasm"
    "epiora-model-wasm crates/epiora-model-wasm/pkg/epiora_model_wasm_bg.wasm"
    "mdb app/public/mdb/mdb.wasm"
  )
  for case in "${cases[@]}"; do
    read -r name rel <<< "$case"
    root="$BATS_TEST_TMPDIR/tree-missing-$name"
    make_module_tree "$root"
    rm "$root/$rel"

    run "$REPO/scripts/wasm-size.sh" gate "$root"
    [ "$status" -eq 1 ]
    [[ "$output" == *"$name: not built"* ]]
    [[ "$output" == *"wasm size gate: $name is not built at $rel"* ]]
  done
}
