#!/usr/bin/env bash
# CI evidence helpers for scripts/release/checkpoint.sh. Sourced by the
# entry point; the pass/fail/warn row functions and the RUN_OF/SHA_OF/
# URL_OF associative arrays live there.

workflow_event_paths() { # <workflow-file> <push|pull_request>
  python3 - "$1" "$2" <<'PY'
import sys
import yaml

d = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))
on = d.get(True) or d.get("on") or {}
cfg = on.get(sys.argv[2]) or {}
if isinstance(cfg, dict):
    for path in cfg.get("paths") or []:
        print(path)
PY
}

workflow_filter_paths() { # <workflow-file>: union of push and pull_request paths, deduplicated
  python3 - "$1" <<'PY'
import sys
import yaml

d = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))
on = d.get(True) or d.get("on") or {}
seen = []
for event in ("push", "pull_request"):
    cfg = on.get(event) or {}
    if not isinstance(cfg, dict):
        continue
    for path in cfg.get("paths") or []:
        if path not in seen:
            seen.append(path)
for path in seen:
    print(path)
PY
}

run_covers_paths() { # <run-sha> <head-sha> <path...>: no filtered path changed between them
  local sha="$1" head="$2" p changed
  shift 2
  git cat-file -e "${sha}^{commit}" 2>/dev/null || return 1
  local specs=()
  for p in "$@"; do
    specs+=(":(glob)$p")
  done
  if [ "${#specs[@]}" -eq 0 ]; then
    changed="$(git diff --name-only "$sha" "$head" -- 2>/dev/null)" || return 1
  else
    changed="$(git diff --name-only "$sha" "$head" -- "${specs[@]}" 2>/dev/null)" || return 1
  fi
  [ -z "$changed" ]
}

changed_paths_for_run() { # <run-sha> <head-sha> <path...>
  local sha="$1" head="$2" p
  shift 2
  local specs=()
  for p in "$@"; do
    specs+=(":(glob)$p")
  done
  if [ "${#specs[@]}" -eq 0 ]; then
    git diff --name-only "$sha" "$head" --
  else
    git diff --name-only "$sha" "$head" -- "${specs[@]}"
  fi
}

record_verified() { # <workflow> <run-id> <sha> <url>
  RUN_OF[$1]="$2"
  SHA_OF[$1]="$3"
  URL_OF[$1]="$4"
}

failed_steps_summary() { # <run-id>
  local out
  if ! out="$(gh run view "$1" --json jobs -q '[.jobs[] | select((.conclusion // "") != "success" and (.conclusion // "") != "skipped") | .name as $j | ([.steps[]? | select(.conclusion == "failure") | .name] | join(", ")) as $s | if $s == "" then $j else "\($j) (\($s))" end] | join("; ")' 2>&1)"; then
    printf 'gh run view failed: %s\n' "$(first_line "$out")"
    return 1
  fi
  [ -n "$out" ] || out="no failed job or step names emitted"
  printf '%s\n' "$out"
}

check_push_ci() { # <workflow>: push-on-main evidence, same rule as the v1.0 checkpoint
  local wf="$1" file=".github/workflows/$1.yml"
  local paths_out paths=() inprog runs_tsv found id sha concl url changed specs p
  if [ ! -f "$file" ]; then
    fail "$wf CI" "$file missing"
    return
  fi
  if ! paths_out="$(workflow_event_paths "$file" push 2>&1)"; then
    fail "$wf CI" "cannot parse push paths in $file: $(first_line "$paths_out")"
    return
  fi
  while IFS= read -r p; do
    [ -n "$p" ] && paths+=("$p")
  done <<<"$paths_out"
  if ! inprog="$(gh run list --workflow "$wf.yml" --branch main --event push --commit "$HEAD_SHA" \
      --json status -q '[.[] | select(.status != "completed")] | length' 2>&1)"; then
    fail "$wf CI" "gh run list failed: $(first_line "$inprog")"
    return
  fi
  [ "$inprog" = 0 ] || warn "$wf CI" "a run for HEAD is still in progress — wait for it and re-run this script"
  if ! runs_tsv="$(gh run list --workflow "$wf.yml" --branch main --event push --status completed --limit 30 \
      --json databaseId,headSha,conclusion,url -q '.[] | [.databaseId, .headSha, .conclusion, .url] | @tsv' 2>&1)"; then
    fail "$wf CI" "gh run list failed: $(first_line "$runs_tsv")"
    return
  fi
  found=""
  while IFS=$'\t' read -r id sha concl url; do
    [ -n "$id" ] || continue
    git merge-base --is-ancestor "$sha" "$HEAD_SHA" 2>/dev/null || continue
    found=1
    specs=()
    for p in "${paths[@]}"; do
      specs+=(":(glob)$p")
    done
    if [ "${#specs[@]}" -eq 0 ]; then
      changed="$(git diff --name-only "$sha" "$HEAD_SHA" -- 2>/dev/null)"
    else
      changed="$(git diff --name-only "$sha" "$HEAD_SHA" -- "${specs[@]}" 2>/dev/null)"
    fi
    if [ "$concl" != success ]; then
      fail "$wf CI" "latest main run $url is '$concl' on ${sha:0:7} (perf red: rerun twice per the Task 17 policy before calling it real)"
    elif [ -n "$changed" ]; then
      fail "$wf CI" "run $url is on ${sha:0:7} but its paths changed since: $(one_line "$changed") — wait for the run on HEAD"
    else
      pass "$wf CI" "$url green on ${sha:0:7}; no $wf-path changes since"
      record_verified "$wf" "$id" "$sha" "$url"
    fi
    break
  done <<<"$runs_tsv"
  [ -n "$found" ] || fail "$wf CI" "no completed main push run on an ancestor of HEAD"
}

check_path_filtered_ci() { # <workflow> <fail|warn>: newest completed run on any branch covering today's filtered tree
  local wf="$1" severity="$2" file=".github/workflows/$1.yml"
  local paths_out paths=() runs_tsv id sha concl url created changed details cmd p
  local newest_url="" newest_sha="" local_url="" local_sha="" local_changed="" saw_local=""
  if [ ! -f "$file" ]; then
    "$severity" "$wf CI" "$file missing"
    return
  fi
  if ! paths_out="$(workflow_filter_paths "$file" 2>&1)"; then
    "$severity" "$wf CI" "cannot parse path filters in $file: $(first_line "$paths_out")"
    return
  fi
  while IFS= read -r p; do
    [ -n "$p" ] && paths+=("$p")
  done <<<"$paths_out"
  if [ "${#paths[@]}" -eq 0 ]; then
    "$severity" "$wf CI" "$file has no push/pull_request path filters"
    return
  fi
  if ! runs_tsv="$(gh run list --workflow "$wf.yml" --status completed --limit 50 \
      --json databaseId,headSha,conclusion,url,createdAt \
      -q '.[] | [.databaseId, .headSha, .conclusion, .url, .createdAt] | @tsv' 2>&1)"; then
    "$severity" "$wf CI" "gh run list failed: $(first_line "$runs_tsv")"
    return
  fi
  while IFS=$'\t' read -r id sha concl url created; do
    [ -n "$id" ] || continue
    [ -n "$newest_url" ] || { newest_url="$url"; newest_sha="$sha"; }
    git cat-file -e "${sha}^{commit}" 2>/dev/null || continue
    if ! changed="$(changed_paths_for_run "$sha" "$HEAD_SHA" "${paths[@]}" 2>&1)"; then
      "$severity" "$wf CI" "git diff for run $url on ${sha:0:7} failed: $(first_line "$changed")"
      return
    fi
    if [ -z "$changed" ]; then
      if [ "$concl" = success ]; then
        pass "$wf CI" "$url green on ${sha:0:7}; no filtered-path changes since"
        record_verified "$wf" "$id" "$sha" "$url"
      else
        details="$(failed_steps_summary "$id")"
        "$severity" "$wf CI" "covering run $url is '$concl' on ${sha:0:7}; failed: $(one_line "$details")"
      fi
      return
    fi
    if [ -z "$saw_local" ]; then
      saw_local=1
      local_url="$url"
      local_sha="$sha"
      local_changed="$changed"
    fi
  done <<<"$runs_tsv"

  cmd="gh workflow run $wf.yml --ref main"
  add_dispatch "$cmd"
  if [ -n "$saw_local" ]; then
    "$severity" "$wf CI" "no covering run in the last 50; newest run ${newest_url:-none} on ${newest_sha:0:7}; newest local run $local_url on ${local_sha:0:7} is stale for: $(one_line "$local_changed") — run: $cmd"
  elif [ -n "$newest_url" ]; then
    "$severity" "$wf CI" "no covering run in the last 50; newest run $newest_url on ${newest_sha:0:7} is not present locally — run: $cmd"
  else
    "$severity" "$wf CI" "no completed runs in the last 50 — run: $cmd"
  fi
}

check_advisory_ci() { # <workflow> <stale-days>: newest completed main run of an unfiltered scheduled/dispatch workflow
  local wf="$1" stale_days="$2" file=".github/workflows/$1.yml"
  local line id sha concl url created age details cmd stale_note=""
  if [ ! -f "$file" ]; then
    warn "$wf CI" "$file missing"
    return
  fi
  if ! line="$(gh run list --workflow "$wf.yml" --branch main --status completed --limit 1 \
      --json databaseId,headSha,conclusion,url,createdAt \
      -q '.[] | [.databaseId, .headSha, .conclusion, .url, .createdAt] | @tsv' 2>&1)"; then
    warn "$wf CI" "gh run list failed: $(first_line "$line")"
    return
  fi
  cmd="gh workflow run $wf.yml --ref main"
  if [ -z "$line" ]; then
    add_dispatch "$cmd"
    warn "$wf CI" "no completed main run — run: $cmd"
    return
  fi
  IFS=$'\t' read -r id sha concl url created <<<"$line"
  if ! age="$(python3 "$LIB_DIR/notes.py" age-days "$created" 2>/dev/null)"; then
    age=999999
  fi
  if [ "$age" -gt "$stale_days" ]; then
    stale_note="; stale ($age days old, threshold $stale_days)"
    add_dispatch "$cmd"
  fi
  if [ "$concl" = success ] && [ "$age" -le "$stale_days" ]; then
    pass "$wf CI" "$url green on main at ${sha:0:7} ($created)"
    record_verified "$wf" "$id" "$sha" "$url"
  elif [ "$concl" = success ]; then
    warn "$wf CI" "stale: $url was green on main at ${sha:0:7} but is $age days old (threshold $stale_days) — run: $cmd"
  else
    details="$(failed_steps_summary "$id")"
    warn "$wf CI" "newest main run $url at ${sha:0:7} on $created is '$concl'$stale_note; failed: $(one_line "$details")"
  fi
}

collect_perf_summary() {
  PERF_TABLE=""
  PERF_FAILED=""
  PERF_SIZES=""
  PERF_NOTES=""
  PERF_JOB_URL=""
  PERF_JOB_ID=""
  local perf_job log pj pc
  [ -n "${RUN_OF[app]:-}" ] || return 0
  if ! perf_job="$(gh run view "${RUN_OF[app]}" --json jobs -q '.jobs[] | select(.name == "perf") | "\(.databaseId) \(.conclusion)"' 2>&1)"; then
    fail "perf gate" "gh run view ${RUN_OF[app]} failed: $(first_line "$perf_job")"
    return
  fi
  perf_job="$(first_line "$perf_job")"
  if [ -z "$perf_job" ]; then
    fail "perf gate" "app run ${RUN_OF[app]} has no perf job"
    return
  fi
  pj="${perf_job%% *}"
  pc="${perf_job##* }"
  if ! log="$(gh api "repos/$REPO/actions/jobs/$pj/logs" 2>&1)"; then
    fail "perf gate" "could not fetch the log of perf job $pj: $(first_line "$log")"
    return
  fi
  PERF_JOB_ID="$pj"
  PERF_JOB_URL="${URL_OF[app]}/job/$pj"
  log="$(sed -E 's/^[0-9TZ:.+-]+ //' <<<"$log")"
  PERF_TABLE="$(awk '/^\| scenario \|/{t=1} t&&/^\|/{print;next} t{exit}' <<<"$log" | awk '!seen[$0]++')"
  PERF_FAILED="$(grep -E '^- run [0-9]+ · ' <<<"$log" | sed -E 's/ · cpu=.*$//' | awk '!seen[$0]++')"
  PERF_SIZES="$(awk '/^\| file \|/{t=1} t&&/^\|/{print;next} t{exit}' <<<"$log" | awk '!seen[$0]++')"
  PERF_NOTES="$(grep -E '^(First-load budget|import-wasm gzip)' <<<"$log" | awk '!seen[$0]++')"
  if [ "$pc" = success ]; then
    pass "perf gate" "owner thresholds held (job $pj)"
  else
    fail "perf gate" "perf job $pj is '$pc'"
  fi
}

check_desktop_artifacts() {
  local dr ds arts missing os smoke
  [ -n "${RUN_OF[desktop]:-}" ] || return 0
  dr="${RUN_OF[desktop]}"
  ds="${SHA_OF[desktop]}"
  if ! arts="$(gh api --paginate "repos/$REPO/actions/runs/$dr/artifacts" -q '.artifacts[] | select(.expired | not) | .name' 2>&1)"; then
    fail "desktop bundles" "gh api artifacts for run $dr failed: $(first_line "$arts")"
  else
    missing=""
    for os in ubuntu-24.04 windows-latest macos-latest; do
      grep -qx "epiora-desktop-$os-$ds" <<<"$arts" || missing="$missing $os"
    done
    if [ -z "$missing" ]; then
      pass "desktop bundles" "Linux, Windows and macOS artifacts present in run $dr"
    else
      fail "desktop bundles" "missing or expired in run $dr:$missing"
    fi
  fi
  if ! smoke="$(gh run view "$dr" --json jobs -q '[.jobs[] | select(.name | test("ubuntu")) | .steps[]? | select(.name | startswith("Linux smoke test")) | .conclusion] | first // empty' 2>&1)"; then
    fail "desktop smoke" "gh run view $dr failed: $(first_line "$smoke")"
  elif [ "$smoke" = success ]; then
    pass "desktop smoke" "Linux smoke test passed in run $dr"
  else
    fail "desktop smoke" "Linux smoke test step is '${smoke:-absent}' in run $dr"
  fi
}
