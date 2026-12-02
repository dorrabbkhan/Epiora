#!/usr/bin/env bash
# Output writers for scripts/release/checkpoint.sh: ci.env,
# checkpoint.md, release-notes.md and the end-of-run dispatch listing.

RELEASE_WORKFLOWS=(app desktop import engine spikes fixtures r-export legacy legacy-golden ei7 openepi fuzz-nightly)

write_ci_env() {
  local wf key
  {
    for wf in "${RELEASE_WORKFLOWS[@]}"; do
      key="$(workflow_env_key "$wf")"
      echo "${key}_RUN=${RUN_OF[$wf]:-}"
      echo "${key}_SHA=${SHA_OF[$wf]:-}"
    done
    echo "HEAD_SHA=$HEAD_SHA"
    echo "TAG=$TAG"
    echo "REPO=$REPO"
    echo "FAILS=$fails"
  } > "$OUT/ci.env"
}

write_checkpoint_report() {
  local cmd
  {
    echo "# Release checkpoint $TAG"
    echo
    echo "- Repo: $REPO"
    echo "- Release candidate: \`$HEAD_SHA\` (HEAD of \`main\` when this ran)"
    echo "- Generated: $(date -u '+%Y-%m-%dT%H:%M:%SZ') by \`scripts/release/checkpoint.sh $V\`"
    if [ "$fails" -eq 0 ]; then
      echo "- Result: **0 FAIL · $warns WARN · $manuals MANUAL** — automated checks green; finish the MANUAL items before publishing"
    else
      echo "- Result: **$fails FAIL · $warns WARN · $manuals MANUAL** — NOT ready; fix every FAIL row and re-run"
    fi
    echo
    echo "| status | check | detail |"
    echo "|---|---|---|"
    cat "$ROWS"
    if [ -n "$PERF_TABLE" ]; then
      echo
      echo "## Performance — app run ${URL_OF[app]:-}, perf job $PERF_JOB_ID"
      echo
      echo "$PERF_TABLE"
      if [ -n "$PERF_FAILED" ]; then
        echo
        echo "Failed samples (truncated — see the job log for the full lines):"
        echo
        echo "$PERF_FAILED"
      fi
      if [ -n "$PERF_SIZES" ]; then
        echo
        echo "### Sizes (gzip -9, bytes)"
        echo
        echo "$PERF_SIZES"
        [ -z "$PERF_NOTES" ] || { echo; echo "$PERF_NOTES"; }
      fi
    fi
    if [ "${#DISPATCH_CMDS[@]}" -gt 0 ]; then
      echo
      if [ "$DISPATCH" = 1 ]; then
        echo "## Commands dispatched after this report"
      else
        echo "## To start the missing runs (or re-run with --dispatch):"
      fi
      echo
      for cmd in "${DISPATCH_CMDS[@]}"; do
        echo "- \`$cmd\`"
      done
      echo
      echo "re-run this script when they finish"
    fi
    echo
    echo "_MANUAL rows are confirmations only the owner can make; see docs/releasing.md. This script is read-only unless --dispatch is explicitly given._"
  } > "$REPORT"
}

write_release_notes() {
  local wf evidence="" url sha
  for wf in "${RELEASE_WORKFLOWS[@]}"; do
    url="${URL_OF[$wf]:-}"
    sha="${SHA_OF[$wf]:-}"
    if [ -n "$url" ]; then
      evidence="${evidence}  - [$wf]($url) — green on \`${sha:0:7}\`"$'\n'
    fi
  done
  if [ -z "$evidence" ]; then
    evidence="  - (no verified workflow runs — checkpoint not green)"$'\n'
  fi
  evidence="${evidence%$'\n'}"
  export V TAG REPO HEAD_SHA BLOB VAL EVIDENCE_MD="$evidence"
  export PERF_TABLE PERF_FAILED PERF_SIZES PERF_NOTES PERF_JOB_URL
  python3 "$LIB_DIR/render-release-notes.py" "docs/release-notes/v$MM.md" "$OUT/release-notes.md"
}

finish_dispatch() {
  local cmd out
  [ "${#DISPATCH_CMDS[@]}" -gt 0 ] || return 0
  echo
  if [ "$DISPATCH" != 1 ]; then
    echo "To start the missing runs (or re-run with --dispatch):"
    for cmd in "${DISPATCH_CMDS[@]}"; do
      echo "  $cmd"
    done
    echo "re-run this script when they finish"
    return 0
  fi
  echo "Dispatching the missing runs:"
  for cmd in "${DISPATCH_CMDS[@]}"; do
    echo "+ $cmd"
    if out="$(bash -c "$cmd" 2>&1)"; then
      echo "  ok: $(first_line "$out")"
    else
      echo "  failed: $(first_line "$out")"
    fi
  done
  echo "re-run this script when they finish"
}
