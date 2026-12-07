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
printf '%s\n' "$@" > "$HOME/devin.argv"
args=("$@")
for ((i = 0; i < ${#args[@]}; i++)); do
  if [ "${args[$i]}" = "--config" ] && [ $((i + 1)) -lt ${#args[@]} ]; then
    printf '%s\n' "${args[$((i + 1))]}" > "$HOME/devin.config-path"
    cp "${args[$((i + 1))]}" "$HOME/devin-config-copy.json"
  fi
done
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

recorded_config_arg() {
  awk 'prev == "--config" { print; exit } { prev = $0 }' "$HOME_DIR/devin.argv"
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

@test "devin_sh_passes_merged_config_in_worktree" {
  mkdir -p "$HOME_DIR/.config/devin" "$REPO/.devin"
  cat > "$HOME_DIR/.config/devin/config.json" <<'JSON'
{
  "version": 1,
  "theme_mode": "dark",
  "agent": {
    "model": "test-model"
  },
  "permissions": {
    "allow": [
      "Write(/user-alpha/**)",
      "Read(/user-beta/**)"
    ],
    "deny": [
      "Write(/user-secret/**)"
    ]
  }
}
JSON
  cat > "$REPO/.devin/config.local.json" <<'JSON'
{
  "permissions": {
    "allow": [
      "Write(/local-alpha/**)",
      "Read(/local-beta/**)"
    ]
  }
}
JSON

  run_devin 20
  [ "$status" -eq 0 ]
  wt="$(worktree_path 20)"
  common="$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir)"
  config_arg="$(recorded_config_arg)"
  copy="$HOME_DIR/devin-config-copy.json"
  [ -n "$config_arg" ]
  [[ "$config_arg" == "$HOME_DIR/epiora-conductor/v9-task20/task-"*.devin-config.json ]]
  [ -f "$config_arg" ]
  cmp -s "$config_arg" "$copy"
  [ "$(jq -c '.version' "$copy")" = "1" ]
  [ "$(jq -r '.theme_mode' "$copy")" = "dark" ]
  [ "$(jq -r '.agent.model' "$copy")" = "test-model" ]
  [ "$(jq -r '.permissions.deny[0]' "$copy")" = "Write(/user-secret/**)" ]
  expected="$(jq -cn \
    --arg user_alpha 'Write(/user-alpha/**)' \
    --arg user_beta 'Read(/user-beta/**)' \
    --arg local_alpha 'Write(/local-alpha/**)' \
    --arg local_beta 'Read(/local-beta/**)' \
    --arg git_common "Write($common/**)" \
    --arg repo "Write($wt/**)" \
    '[ $user_alpha, $user_beta, $local_alpha, $local_beta, $git_common, $repo ]')"
  [ "$(jq -c '.permissions.allow' "$copy")" = "$expected" ]
}

@test "devin_sh_merged_config_without_user_or_local_config" {
  run_devin 21
  [ "$status" -eq 0 ]
  wt="$(worktree_path 21)"
  common="$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir)"
  copy="$HOME_DIR/devin-config-copy.json"
  expected="$(jq -cn \
    --arg git_common "Write($common/**)" \
    --arg repo "Write($wt/**)" \
    '[ $git_common, $repo ]')"
  [ "$(jq -c 'keys' "$copy")" = '["permissions"]' ]
  [ "$(jq -c '.permissions.allow' "$copy")" = "$expected" ]
}

@test "devin_sh_merged_config_dedupes_grants" {
  wt="$("$REPO/scripts/conductor/worktree.sh" v9 22)"
  common="$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir)"
  mkdir -p "$HOME_DIR/.config/devin" "$REPO/.devin"
  jq -n \
    --arg user 'Write(/user-dup/**)' \
    --arg git_common "Write($common/**)" \
    '{ version: 1, permissions: { allow: [ $user, $git_common, $user ] } }' \
    > "$HOME_DIR/.config/devin/config.json"
  jq -n \
    --arg local 'Write(/local-dup/**)' \
    --arg repo "Write($wt/**)" \
    '{ permissions: { allow: [ $local, $repo, $local ] } }' \
    > "$REPO/.devin/config.local.json"

  run_devin 22
  [ "$status" -eq 0 ]
  copy="$HOME_DIR/devin-config-copy.json"
  expected="$(jq -cn \
    --arg user 'Write(/user-dup/**)' \
    --arg git_common "Write($common/**)" \
    --arg local 'Write(/local-dup/**)' \
    --arg repo "Write($wt/**)" \
    '[ $user, $git_common, $local, $repo ]')"
  [ "$(jq -c '.permissions.allow' "$copy")" = "$expected" ]
}

@test "devin_sh_detached_session_gets_config" {
  mkdir -p "$HOME_DIR/.config/devin"
  jq -n '{ version: 1, permissions: { allow: [ "Write(/detach-user/**)" ] } }' \
    > "$HOME_DIR/.config/devin/config.json"

  run_devin 23 DEVIN_DETACH=1
  [ "$status" -eq 0 ]
  last_index=$((${#lines[@]} - 1))
  out="${lines[$last_index]}"
  for _ in $(seq 1 100); do
    [ -f "$out.rc" ] && break
    sleep 0.05
  done
  [ -f "$out.rc" ]
  [ "$(cat "$out.rc")" = "0" ]
  config_arg="$(recorded_config_arg)"
  copy="$HOME_DIR/devin-config-copy.json"
  [ -n "$config_arg" ]
  [[ "$config_arg" == "$HOME_DIR/epiora-conductor/v9-task23/task-"*.devin-config.json ]]
  [ -f "$config_arg" ]
  cmp -s "$config_arg" "$copy"
  [ "$(jq -r '.permissions.allow[0]' "$copy")" = "Write(/detach-user/**)" ]
}

@test "devin_sh_invalid_user_config_exits_2" {
  mkdir -p "$HOME_DIR/.config/devin"
  printf '{not json\n' > "$HOME_DIR/.config/devin/config.json"

  run_devin 24
  [ "$status" -eq 2 ]
  [[ "$output" == *"$HOME_DIR/.config/devin/config.json"* ]]
  [ ! -e "$HOME_DIR/devin.argv" ]
}
