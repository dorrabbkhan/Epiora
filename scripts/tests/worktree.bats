#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"

setup() {
  DIR="$BATS_TEST_TMPDIR"
  SEED="$DIR/seed"
  ORIGIN="$DIR/origin.git"
  REPO="$DIR/repo"
  HOME_DIR="$DIR/home"
  STUBS="$DIR/stubs"
  mkdir -p "$SEED/scripts/conductor/bin" "$HOME_DIR/.config/epiora-conductor" "$STUBS"
  for f in worktree.sh devin.sh app-env.sh; do
    install -m 755 "$ROOT/scripts/conductor/$f" "$SEED/scripts/conductor/$f"
  done
  install -m 755 "$ROOT/scripts/conductor/bin/gh" "$SEED/scripts/conductor/bin/gh"
  install -m 755 "$ROOT/scripts/conductor/bin/git-credential-epiora" \
    "$SEED/scripts/conductor/bin/git-credential-epiora"
  printf 'BOT_USER_ID=1\n' > "$HOME_DIR/.config/epiora-conductor/app.env"
  printf '# worktree test repo\n' > "$SEED/README.md"

  git init -q -b main "$SEED"
  git -C "$SEED" add .
  git -c user.name=Test -c user.email=test@example.com -C "$SEED" commit -qm init
  git clone -q --bare "$SEED" "$ORIGIN"
  git clone -q "$ORIGIN" "$REPO"

  cat > "$STUBS/devin" <<'EOF'
#!/usr/bin/env bash
if [ "${STUB_CHECKOUT_BRANCH:-}" = "1" ]; then
  git checkout -q -b session-branch
fi
echo "PWD=$(pwd)"
echo "PATH=$PATH"
EOF
  chmod +x "$STUBS/devin"
  printf 'the task prompt\n' > "$DIR/prompt.md"
}

run_devin() { # task-id [extra env...]
  local task="$1"
  shift
  run env HOME="$HOME_DIR" PATH="$STUBS:$PATH" DEVIN_DETACH=0 "$@" \
    "$REPO/scripts/conductor/devin.sh" task v9 "$task" "$DIR/prompt.md"
}

worktree_path() { # task-id
  printf '%s/.worktrees/v9-task%s' "$REPO" "$1"
}

@test "creates_detached_at_origin_main" {
  printf 'upstream update\n' >> "$SEED/README.md"
  git -C "$SEED" add README.md
  git -c user.name=Test -c user.email=test@example.com -C "$SEED" commit -qm update
  git -C "$SEED" push -q "$ORIGIN" main
  before="$(git -C "$REPO" rev-parse origin/main)"

  run --separate-stderr "$REPO/scripts/conductor/worktree.sh" v9 1
  [ "$status" -eq 0 ]
  [ "$(git -C "$REPO" rev-parse origin/main)" != "$before" ]
  [ "${#lines[@]}" -eq 1 ]
  wt="$(worktree_path 1)"
  [ "$output" = "$wt" ]
  [ -d "$wt" ]
  [ "$(git -C "$wt" rev-parse HEAD)" = "$(git -C "$REPO" rev-parse origin/main)" ]
  [ -z "$(git -C "$wt" symbolic-ref --short -q HEAD || true)" ]
}

@test "parallel_first_time_creation_all_succeed" {
  printf 'parallel upstream update\n' >> "$SEED/README.md"
  git -C "$SEED" add README.md
  git -c user.name=Test -c user.email=test@example.com -C "$SEED" commit -qm parallel-update
  git -C "$SEED" push -q "$ORIGIN" main
  expected="$(git -C "$SEED" rev-parse main)"

  tasks=(10 11 12 13)
  pids=()
  for task in "${tasks[@]}"; do
    "$REPO/scripts/conductor/worktree.sh" v9 "$task" \
      >"$DIR/parallel-$task.out" 2>"$DIR/parallel-$task.err" &
    pids+=("$!")
  done

  statuses=()
  for pid in "${pids[@]}"; do
    if wait "$pid"; then
      statuses+=(0)
    else
      statuses+=("$?")
    fi
  done
  [ "${statuses[*]}" = "0 0 0 0" ]

  for task in "${tasks[@]}"; do
    wt="$(worktree_path "$task")"
    [ -d "$wt" ]
    [ "$(cat "$DIR/parallel-$task.out")" = "$wt" ]
    [ "$(git -C "$wt" rev-parse HEAD)" = "$expected" ]
    [ -z "$(git -C "$wt" symbolic-ref --short -q HEAD || true)" ]
  done
}

@test "second_call_reuses_and_prints_same_path" {
  wt="$(worktree_path 2)"
  first="$("$REPO/scripts/conductor/worktree.sh" v9 2)"
  [ "$first" = "$wt" ]
  printf 'keep me\n' > "$wt/marker"
  run "$REPO/scripts/conductor/worktree.sh" v9 2
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$output" = "$first" ]
  [ "$(cat "$wt/marker")" = "keep me" ]
}

@test "seeds_caches_by_hardlink_without_target_or_node_modules" {
  for d in .cargo-home .npm-cache .pw-browsers .local-bin; do
    mkdir -p "$REPO/$d"
    printf 'seed %s\n' "$d" > "$REPO/$d/seed.txt"
  done
  mkdir -p "$REPO/target" "$REPO/node_modules"
  printf 'do not copy\n' > "$REPO/target/blob"
  printf 'do not copy\n' > "$REPO/node_modules/blob"

  wt="$("$REPO/scripts/conductor/worktree.sh" v9 3)"
  for d in .cargo-home .npm-cache .pw-browsers .local-bin; do
    [ -f "$wt/$d/seed.txt" ]
    [ "$(stat -c '%d:%i' "$REPO/$d/seed.txt")" = "$(stat -c '%d:%i' "$wt/$d/seed.txt")" ]
  done
  [ ! -e "$wt/target" ]
  [ ! -e "$wt/node_modules" ]
}

@test "remove_refuses_dirty_worktree_exit_3" {
  wt="$("$REPO/scripts/conductor/worktree.sh" v9 4)"
  printf 'dirty\n' >> "$wt/scripts/conductor/devin.sh"
  run "$REPO/scripts/conductor/worktree.sh" --remove v9 4
  [ "$status" -eq 3 ]
  [[ "$output" == *"uncommitted tracked changes"* ]]
  [ -d "$wt" ]
  git -C "$REPO" worktree list --porcelain | grep -Fx "worktree $wt"
}

@test "remove_clean_worktree_and_prune" {
  for d in .cargo-home .npm-cache .pw-browsers .local-bin; do
    mkdir -p "$REPO/$d"
    printf 'seed %s\n' "$d" > "$REPO/$d/seed.txt"
  done
  wt="$("$REPO/scripts/conductor/worktree.sh" v9 5)"
  run "$REPO/scripts/conductor/worktree.sh" --remove v9 5
  [ "$status" -eq 0 ]
  [ ! -e "$wt" ]
  ! git -C "$REPO" worktree list --porcelain | grep -Fx "worktree $wt"
}

@test "devin_sh_uses_task_worktree_by_default" {
  run_devin 6 STUB_CHECKOUT_BRANCH=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"PWD=$(worktree_path 6)"* ]]
  [ "$(git -C "$(worktree_path 6)" symbolic-ref --short HEAD)" = "session-branch" ]
}

@test "devin_sh_repo_override_wins" {
  git clone -q "$ORIGIN" "$DIR/override"
  run_devin 7 REPO="$DIR/override"
  [ "$status" -eq 0 ]
  [[ "$output" == *"PWD=$DIR/override"* ]]
  [ ! -e "$(worktree_path 7)" ]
}

@test "devin_sh_shared_mode_restores_checkout" {
  run_devin 8 DEVIN_SHARED_CHECKOUT=1 STUB_CHECKOUT_BRANCH=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"PWD=$REPO"* ]]
  [ "$(git -C "$REPO" symbolic-ref --short HEAD)" = "main" ]
}

@test "path_has_one_conductor_bin" {
  wtbin="$(worktree_path 9)/scripts/conductor/bin"
  run env HOME="$HOME_DIR" DEVIN_DETACH=0 \
    PATH="$STUBS:$REPO/scripts/conductor/bin:$wtbin:$PATH" \
    "$REPO/scripts/conductor/devin.sh" task v9 9 "$DIR/prompt.md"
  [ "$status" -eq 0 ]
  printed_path="$(printf '%s\n' "$output" | sed -n 's/^PATH=//p' | head -1)"
  [ -n "$printed_path" ]
  count=0
  IFS=: read -ra parts <<< "$printed_path"
  for part in "${parts[@]}"; do
    case "$part" in
      */scripts/conductor/bin) count=$((count + 1)) ;;
    esac
  done
  [ "$count" -le 1 ]
}
