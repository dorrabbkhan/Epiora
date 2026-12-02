#!/usr/bin/env bash
# Chromium performance gate (spec §5.3): builds the release wasm pkg,
# installs the pinned Playwright from bench/package-lock.json, and runs
# the 1,000,000-row bench in Chromium. Writes
# crates/epiora-wasm/bench/bench-results.json and fails if the median of
# 5 runs of `datasetFromColumns` + stratified `tables` is ≥ 1000 ms.
#
#   scripts/bench.sh
#   scripts/bench.sh legacy-large [rows] [output.mdb]
#
# The second form is the v1.1 legacy perf generator entry point; it
# only writes the synthetic Access project and exits. The browser
# scenario consuming that file is gated in app/perf/gate-eval.ts at
# 5,343 ms (owner re-pick 2026-12-02, PR #134; Task 19's 3,255 ms
# superseded), not here.
# Chromium is installed only under CI (`npx playwright install
# --with-deps chromium`); locally it must already be present — the
# version is pinned by the exact @playwright/test in package-lock.json.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [ "${1:-}" = legacy-large ]; then
  exec node scripts/bench/legacy-large.mjs "${2:-22176}" "${3:-target/perf/legacy-large.mdb}"
fi

scripts/wasm-build.sh release

cd crates/epiora-wasm/bench
npm ci
if [ -n "${CI:-}" ]; then
  npx playwright install --with-deps chromium
fi
npx playwright test
