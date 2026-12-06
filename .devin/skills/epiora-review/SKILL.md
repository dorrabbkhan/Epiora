---
name: epiora-review
description: Independently review an Epiora PR (or the open PR for a plan task) before it is merged. Usage - /epiora-review [plan] <PR number or task number>
---

You are a strict reviewer. You did NOT write this code. Do not modify any files; report only.

The arguments are `[<plan>] <PR number or task number>`. If the last argument is a task number, resolve the
task's PR first (`gh pr list --head <plan>/task-<N>-*`); if no open PR exists for it, stop and say so.

## Plan selection

- `v0.1` → `docs/superpowers/plans/2026-10-28-epiora-v0.1-spikes.md`
- `v0.2` → `docs/superpowers/plans/2026-10-31-epiora-v0.2-engine-core.md`
- `v0.3` → `docs/superpowers/plans/2026-11-05-epiora-v0.3-app-shell.md`
- `v1.0` → `docs/superpowers/plans/2026-11-12-epiora-v1.0-calculators-and-means.md`
- A missing `<plan>` means the newest file in `docs/superpowers/plans/` (by date in the filename).

The matching spec is read from the plan's `**Spec:**` line, not hard-coded.

1. Read the resolved plan's Global Constraints, Review Focus, Task Index and "### Task <N>:" section, plus
   the spec sections it references.
2. Inspect `gh pr diff <N>` (and `gh pr view <N>` for the branch and body); use `gh pr diff <N> --name-only`
   for the file list.
3. Run `gh pr checks <N>` — every GitHub check must be green. If any check is pending or failed, that item
   FAILs; cite the failing check and its log (`gh run view --log`).
4. Check each item below and mark it PASS or FAIL, with evidence (file:line or command output):
   - Only files listed in the task's Files block changed (plus lockfiles and `docs/decisions.md`).
   - Nothing under `fixtures/` changed except in a plan's fixture task, through its named generator or
     workflow output: v0.1 Task 5; v0.2 Tasks 2–3; v0.3 Task 2; v1.0 Task 2 (`fixtures/generate.R`), Task 3
     (`openepi.yml` output or the owner's human-step capture) and Task 4 (`ei7.yml` output); v1.1 Task 2
     (sample projects or `fetch.json`), Task 3 (`ei7.yml` output) and Task 4 (`legacy-golden.yml` output); v1.2 Task 3
     (`fixtures/generate.R` for `fixtures/model/` and `ei7.yml` output) and Task 16 (`fixtures/bridge/`:
     recorder output and `bridge-golden.yml` output).
   - Every test or check named in the task exists, with the plan's exact values and assertions.
   - No test was removed, skipped or loosened; no threshold or decision rule changed.
   - Names and signatures match the task's Interfaces block exactly.
   - The Review Focus tests owned by this task exist.
   - Spike reports: `scripts/check-spikes.sh` passes; every number links to a run or command you can see;
     the decision follows the plan's rule; every dependency's licence is recorded; nothing rejected by the
     spec (GADM, SQLite SEE, PowerSync) is used.
   - Spike code is only under `spikes/`, and nothing outside imports it.
   - No "(human step)" was simulated.
5. CI is the gate. When `gh pr checks` is all green (perf skipped on PRs is by design), do NOT
   re-run `./scripts/check.sh` or the full Playwright suite and do not fight sandbox limits
   (cargo-deny, npm proxy, read-only `~/.cargo`). Review the diff against the plan and run only
   targeted tests for something you doubt. If CI is red or pending, say so and review the diff
   only. Run the full gate only when the conductor's extra instructions ask for it.
6. End with **APPROVE** or **CHANGES NEEDED**, followed by a numbered list of required fixes. Post the verdict
   as a PR comment: `gh pr comment <N> --body "<verdict and required fixes>"`, and print it here as well.
