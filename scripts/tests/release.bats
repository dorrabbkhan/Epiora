#!/usr/bin/env bats

ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
CK="$ROOT/scripts/release/checkpoint.sh"
CA="$ROOT/scripts/release/collect-assets.sh"
VD="$ROOT/scripts/release/verify-deploy.py"

setup() {
  DIR="$(mktemp -d)"
}

teardown() {
  rm -rf "$DIR"
}

# A temp git repo with the five version files checkpoint.sh reads.
fake_repo() { # version_to_write
  mkdir -p "$DIR/repo/app/src-tauri"
  git -C "$DIR/repo" init -q
  printf '{"version":"%s"}' "$1" > "$DIR/repo/app/package.json"
  printf '{"version":"%s","packages":{"":{"version":"%s"}}}' "$1" "$1" > "$DIR/repo/app/package-lock.json"
  printf '{"version":"%s"}' "$1" > "$DIR/repo/app/src-tauri/tauri.conf.json"
  printf '[workspace.package]\nversion = "%s"\n' "$1" > "$DIR/repo/app/src-tauri/Cargo.toml"
  printf '[workspace.package]\nversion = "0.2.0"\n' > "$DIR/repo/Cargo.toml"
}

@test "checkpoint.sh: usage error on no args and on a bad version" {
  run "$CK"
  [ "$status" -eq 2 ]
  [[ "$output" == *usage:* ]]
  run "$CK" 0.3
  [ "$status" -eq 2 ]
  [[ "$output" == *usage:* ]]
}

@test "checkpoint.sh --versions-only fails on a version mismatch" {
  fake_repo 9.9.9
  run bash -c "cd '$DIR/repo' && '$CK' --versions-only 0.3.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *"expected 0.3.0"* ]]
}

@test "checkpoint.sh --versions-only passes when every field matches" {
  fake_repo 0.3.0
  run bash -c "cd '$DIR/repo' && '$CK' --versions-only 0.3.0"
  [ "$status" -eq 0 ]
  [[ "$output" == *"all app version fields are 0.3.0"* ]]
}

@test "checkpoint.sh fails closed when gh pr list errors (gh stub)" {
  fake_repo 0.3.0
  mkdir -p "$DIR/bin"
  cat > "$DIR/bin/gh" <<'EOF'
#!/usr/bin/env bash
if [ "$1 $2" = "repo view" ]; then echo 'stub/stub'; exit 0; fi
if [ "$1 $2" = "pr list" ]; then echo 'stub: pr list boom' >&2; exit 1; fi
echo "stub: unhandled gh $*" >&2; exit 1
EOF
  chmod +x "$DIR/bin/gh"
  run env PATH="$DIR/bin:$PATH" bash -c "cd '$DIR/repo' && '$CK' 0.3.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *"owner gates merged"* ]]
  [[ "$output" == *"gh pr list failed"* ]]
  [[ "$output" != *"no open [OWNER GATE]/[OWNER REVIEW] PR"* ]]
}

@test "collect-assets.sh: usage error on no args" {
  run "$CA"
  [ "$status" -eq 2 ]
  [[ "$output" == *usage:* ]]
}

@test "collect-assets.sh refuses when the checkpoint has not run" {
  run "$CA" 9.9.9
  [ "$status" -eq 1 ]
  [[ "$output" == *"no target/release/v9.9.9/ci.env"* ]]
}

@test "collect-assets.sh refuses when the checkpoint reported FAILs" {
  mkdir -p "$DIR/repo/target/release/v9.9.9"
  git -C "$DIR/repo" init -q
  cat > "$DIR/repo/target/release/v9.9.9/ci.env" <<'EOF'
DESKTOP_RUN=1
DESKTOP_SHA=abc
HEAD_SHA=abc
TAG=v9.9.9
REPO=x/y
FAILS=2
EOF
  run bash -c "cd '$DIR/repo' && '$CA' 9.9.9"
  [ "$status" -eq 1 ]
  [[ "$output" == *"2 FAIL(s)"* ]]
}

@test "collect-assets.sh --check-name enforces the filename version" {
  run "$CA" --check-name 0.3.0 "Epiora_0.3.0_x64-setup.exe"
  [ "$status" -eq 0 ]
  run "$CA" --check-name 0.3.0 "Epiora_9.9.9_x64-setup.exe"
  [ "$status" -eq 1 ]
  run "$CA" --check-name 0.3.0 "Epiora-0.3.0-1.x86_64.rpm"
  [ "$status" -eq 0 ]
  run "$CA" --check-name 0.3.0 "README.txt"
  [ "$status" -eq 1 ]
  run "$CA" --check-name 0.3.0
  [ "$status" -eq 2 ]
}

@test "collect-assets.sh --title prints the releasing.md title" {
  mkdir -p "$DIR/repo/docs"
  git -C "$DIR/repo" init -q
  cat > "$DIR/repo/docs/releasing.md" <<'EOF'
| field | value |
|---|---|
| Release title | `Epiora v9.9.9 — App shell` |
| Title | `Epiora v9.9.9 — App shell` |
EOF
  run bash -c "cd '$DIR/repo' && '$CA' --title 9.9.9"
  [ "$status" -eq 0 ]
  [[ "$output" == "Epiora v9.9.9 — App shell" ]]
}

@test "collect-assets.sh --title refuses a missing, disagreeing or wrong-version title" {
  mkdir -p "$DIR/repo/docs"
  git -C "$DIR/repo" init -q
  echo "# no title row" > "$DIR/repo/docs/releasing.md"
  run bash -c "cd '$DIR/repo' && '$CA' --title 9.9.9"
  [ "$status" -eq 1 ]
  cat > "$DIR/repo/docs/releasing.md" <<'EOF'
| Release title | `Epiora v9.9.9 — App shell` |
| Title | `Epiora v9.9.9 — Something else` |
EOF
  run bash -c "cd '$DIR/repo' && '$CA' --title 9.9.9"
  [ "$status" -eq 1 ]
  cat > "$DIR/repo/docs/releasing.md" <<'EOF'
| Title | `Epiora v0.3.0 — App shell` |
EOF
  run bash -c "cd '$DIR/repo' && '$CA' --title 9.9.9"
  [ "$status" -eq 1 ]
}

@test "verify-deploy.py: usage error on no args" {
  run python3 "$VD"
  [ "$status" -eq 2 ]
}

@test "verify-deploy.py --self-test passes compliant and catches broken" {
  run python3 "$VD" --self-test
  [ "$status" -eq 0 ]
  [[ "$output" == *"self-test OK"* ]]
}


DC="$ROOT/scripts/release/desktop-check.sh"
NOTES="$ROOT/scripts/release/lib/notes.py"
CILIB="$ROOT/scripts/release/lib/ci.sh"

stub_gh_unhandled() {
  mkdir -p "$DIR/bin"
  cat > "$DIR/bin/gh" <<'GH_EOF'
#!/usr/bin/env bash
if [ "$1 $2" = "repo view" ]; then echo 'stub/stub'; exit 0; fi
echo "stub: unhandled gh $*" >&2; exit 1
GH_EOF
  chmod +x "$DIR/bin/gh"
}

@test "checkpoint.sh: unknown option exits 2 with usage" {
  run "$CK" --bogus 1.1.0
  [ "$status" -eq 2 ]
  [[ "$output" == *usage:* ]]
}

@test "closing record accepts the close heading form" {
  cat > "$DIR/decisions.md" <<'EOF'
### v1.1 close (2026-12-01)

Decision: closed.
EOF
  run python3 "$NOTES" closing-record 1.1 "$DIR/decisions.md"
  [ "$status" -eq 0 ]
}

@test "closing record accepts the old task-closed heading form" {
  cat > "$DIR/decisions.md" <<'EOF'
### v1.1 Task 21 — v1.1 closed

Decision: closed.
EOF
  run python3 "$NOTES" closing-record 1.1 "$DIR/decisions.md"
  [ "$status" -eq 0 ]
}

@test "closing record rejects the wrong version" {
  cat > "$DIR/decisions.md" <<'EOF'
### v1.0 close (2026-11-01)

Decision: closed.
EOF
  run python3 "$NOTES" closing-record 1.1 "$DIR/decisions.md"
  [ "$status" -eq 1 ]
}

@test "checkpoint.sh reports a FAIL row when the release notes file is missing" {
  fake_repo 1.1.0
  stub_gh_unhandled
  run env PATH="$DIR/bin:$PATH" bash -c "cd '$DIR/repo' && '$CK' --no-net 1.1.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *"release notes"* ]]
  [[ "$output" == *"missing"* ]]
}

@test "checkpoint.sh reports a FAIL row when release notes lack Known limitations" {
  fake_repo 1.1.0
  stub_gh_unhandled
  mkdir -p "$DIR/repo/docs/release-notes"
  cat > "$DIR/repo/docs/release-notes/v1.1.md" <<'EOF'
Epiora v1.1.0 notes without the required section.
EOF
  run env PATH="$DIR/bin:$PATH" bash -c "cd '$DIR/repo' && '$CK' --no-net 1.1.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *"release notes"* ]]
  [[ "$output" == *"Known limitations"* ]]
}

@test "validation Gates parser accepts an all-PASS table" {
  cat > "$DIR/report.md" <<'EOF'
## Gates

| gate | threshold | measured | verdict |
|---|---|---|---|
| first load | < 1 | 0 | PASS |
| `import_1m` median, persistent profile | ≤ 2 | 1 | PASS |

## Performance — app run attempt 1

| scenario | ok | failed |
|---|---|---|
| ignored | 0 | FAIL |
EOF
  run python3 "$NOTES" gates "$DIR/report.md"
  [ "$status" -eq 0 ]
}

@test "validation Gates parser rejects one FAIL data row" {
  cat > "$DIR/report.md" <<'EOF'
## Gates

| gate | threshold | measured | verdict |
|---|---|---|---|
| first load | < 1 | 2 | PASS |
| `import_1m` median, persistent profile | ≤ 2 | 3 | FAIL |
EOF
  run python3 "$NOTES" gates "$DIR/report.md"
  [ "$status" -eq 1 ]
  [[ "$output" == *"import_1m"* ]]
}

init_coverage_repo() {
  mkdir -p "$DIR/repo/crates/epiora-mdb"
  git -C "$DIR/repo" init -q
  git -C "$DIR/repo" config user.email test@example.com
  git -C "$DIR/repo" config user.name Test
  echo one > "$DIR/repo/crates/epiora-mdb/code.rs"
  echo root > "$DIR/repo/other.txt"
  git -C "$DIR/repo" add .
  git -C "$DIR/repo" commit -qm base
}

@test "R3 path coverage: unchanged filtered paths are covered" {
  init_coverage_repo
  base="$(git -C "$DIR/repo" rev-parse HEAD)"
  echo changed > "$DIR/repo/other.txt"
  git -C "$DIR/repo" add other.txt
  git -C "$DIR/repo" commit -qm outside
  head="$(git -C "$DIR/repo" rev-parse HEAD)"
  run bash -c "source '$CILIB'; cd '$DIR/repo'; run_covers_paths '$base' '$head' 'crates/epiora-mdb/**'"
  [ "$status" -eq 0 ]
}

@test "R3 path coverage: a changed filtered path is not covered" {
  init_coverage_repo
  base="$(git -C "$DIR/repo" rev-parse HEAD)"
  echo changed > "$DIR/repo/crates/epiora-mdb/code.rs"
  git -C "$DIR/repo" add crates/epiora-mdb/code.rs
  git -C "$DIR/repo" commit -qm inside
  head="$(git -C "$DIR/repo" rev-parse HEAD)"
  run bash -c "source '$CILIB'; cd '$DIR/repo'; run_covers_paths '$base' '$head' 'crates/epiora-mdb/**'"
  [ "$status" -eq 1 ]
}

fake_desktop_repo() {
  mkdir -p "$DIR/repo/target/release/v1.1.0/upload" "$DIR/home" "$DIR/xdg"
  git -C "$DIR/repo" init -q
}

@test "desktop-check.sh fails on a plaintext SQLite header" {
  fake_desktop_repo
  mkdir -p "$DIR/xdg/org.epiora.app"
  printf 'SQLite format 3\0rest' > "$DIR/xdg/org.epiora.app/epiora.db"
  run env HOME="$DIR/home" XDG_DATA_HOME="$DIR/xdg" bash -c "cd '$DIR/repo' && '$DC' 1.1.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *FAIL* ]]
  [[ "$output" == *plaintext* ]]
}

@test "desktop-check.sh passes on a non-plaintext store header" {
  fake_desktop_repo
  mkdir -p "$DIR/xdg/org.epiora.app"
  printf 'ciphertext-not-sqlite' > "$DIR/xdg/org.epiora.app/epiora.db"
  run env HOME="$DIR/home" XDG_DATA_HOME="$DIR/xdg" bash -c "cd '$DIR/repo' && '$DC' 1.1.0"
  [ "$status" -eq 0 ]
  [[ "$output" == *PASS* ]]
  [[ "$output" == *encrypted* ]]
}

@test "desktop-check.sh skips a missing store with the owner instruction" {
  fake_desktop_repo
  run env HOME="$DIR/home" XDG_DATA_HOME="$DIR/xdg" bash -c "cd '$DIR/repo' && '$DC' 1.1.0"
  [ "$status" -eq 0 ]
  [[ "$output" == *SKIP* ]]
  [[ "$output" == *"start the app and import a file first"* ]]
}

@test "desktop-check.sh fails when SHA256SUMS does not verify" {
  fake_desktop_repo
  printf 'bundle-bytes' > "$DIR/repo/target/release/v1.1.0/upload/Epiora_1.1.0_amd64.AppImage"
  echo '0000000000000000000000000000000000000000000000000000000000000000  Epiora_1.1.0_amd64.AppImage' \
    > "$DIR/repo/target/release/v1.1.0/upload/SHA256SUMS.txt"
  run env HOME="$DIR/home" XDG_DATA_HOME="$DIR/xdg" bash -c "cd '$DIR/repo' && '$DC' 1.1.0"
  [ "$status" -eq 1 ]
  [[ "$output" == *FAIL* ]]
  [[ "$output" == *SHA256SUMS* ]]
}
