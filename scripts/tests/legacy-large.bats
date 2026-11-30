# scripts/bench/legacy-large.mjs builds the synthetic v1.1 legacy perf
# project. The generator is deterministic and grows the pinned Sample.mdb
# layout without touching fixtures/.

REPO="$BATS_TEST_DIRNAME/../.."

@test "legacy large generator is deterministic and records the target row count" {
  out1="$BATS_TEST_TMPDIR/legacy-1.mdb"
  out2="$BATS_TEST_TMPDIR/legacy-2.mdb"
  run node "$REPO/scripts/bench/legacy-large.mjs" 2200 "$out1"
  [ "$status" -eq 0 ]
  [ -f "$out1" ]
  run node "$REPO/scripts/bench/legacy-large.mjs" 2200 "$out2"
  [ "$status" -eq 0 ]
  cmp -s "$out1" "$out2"

  node - "$out1" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
const b = fs.readFileSync(file);
if (b.length % 4096 !== 0) throw new Error('length is not page-aligned');
for (const tablePage of [166, 219]) {
  const rows = b.readUInt32LE(tablePage * 4096 + 16);
  if (rows !== 2200) throw new Error(`table page ${tablePage} rows ${rows} != 2200`);
}
if (b.length <= 3674112) throw new Error('no pages appended');
NODE
}

@test "generator_runs_from_app_dir" {
  out="$BATS_TEST_TMPDIR/app-dir.mdb"
  cd "$REPO/app"
  run node ../scripts/bench/legacy-large.mjs 2160 "$out"
  [ "$status" -eq 0 ]
  [ -f "$out" ]
}

@test "legacy large generator rejects a target below Sample.mdb's rows" {
  run node "$REPO/scripts/bench/legacy-large.mjs" 2000 "$BATS_TEST_TMPDIR/too-small.mdb"
  [ "$status" -ne 0 ]
  [[ "$output" == *"greater than"* ]]
}

@test "bench.sh legacy-large mode delegates to the generator" {
  out="$BATS_TEST_TMPDIR/bench-legacy.mdb"
  run "$REPO/scripts/bench.sh" legacy-large 2200 "$out"
  [ "$status" -eq 0 ]
  [ -f "$out" ]
}
