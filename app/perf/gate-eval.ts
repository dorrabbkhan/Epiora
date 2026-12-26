// Perf gate evaluation and batch id (v0.3 plan Task 17, spec §10.3) —
// extracted from perf.spec.ts so app/scripts/perf-gate.test.mjs (the
// `node --test scripts/*.test.mjs` lane of check-app.sh) exercises
// the real gate code; the spec imports these and only does the IO
// (results.jsonl in, gates.md out) and the Playwright expect.
//
// Erasable syntax only: the node:test lane imports this file
// directly and Node strips the types at load.

// Owner-picked thresholds. import_1m and open_tables_1m: PR #52
// comment, 2026-11-11
// (https://github.com/dorrabbkhan/Epiora/pull/52#issuecomment-6807191386)
// — basis is p90 × 1.25 of the persistent-profile run 43025510601.
// means_1m: the owner's pick recorded on PR #94 (2026-11-19, via
// docs/conductor/notes/v1.0/task19.md) — the Task 18 proposal in
// docs/perf/v1.0-measurement.md, slowest attempt's p90 2,538.2 × 1.25.
// legacy_import_large: owner re-pick on 2026-12-02 in PR #134 —
// worst observed p90 4,273.9 ms (run 46737257704) × 1.25, rounded up;
// this supersedes the PR #131 pick of 3,255 ms for this scenario only.
// logistic_large: owner decision on 2026-12-24 in PR #163 (option B) —
// max observed p90 2,345.4 ms × 1.25, rounded up.
// A scenario passes when the median `ms` of its successful samples is
// ≤ the threshold; a scenario with no successful sample cannot pass.
// The CSV-row gates evaluate the `1m` scenario names only: a run at
// another PERF_ROWS records `*_<label>` names they do not apply to.
// `legacy_import_large` and `logistic_large` have no row suffix, so
// they are evaluated whenever the harness runs them, at any PERF_ROWS
// label.
export const GATES: Record<string, number> = {
  import_1m: 89_550, // p90 71,639.3 ms × 1.25
  open_tables_1m: 2_874, // p90 2,299.2 ms × 1.25
  means_1m: 3_173, // p90 2,538.2 ms × 1.25 (owner pick, PR #94)
  legacy_import_large: 5_343, // worst p90 4,273.9 ms (run 46737257704) × 1.25 (owner re-pick 2026-12-02, PR #134; was 3,255, PR #131)
  logistic_large: 2_932, // max p90 2,345.4 ms × 1.25 (owner decision 2026-12-24, PR #163 option B)
};

const ROW_LABEL_GATES = new Set(['import_1m', 'open_tables_1m', 'means_1m']);

export type PerfLine = Record<string, unknown> & {
  scenario?: string;
  ms?: number;
  error?: string;
  skipped?: string;
};

/** The batch id stamped on every recorded line — the gate test
 *  evaluates this invocation's samples only, so a stale
 *  results.jsonl from an earlier local run can't pass or fail it.
 *  It must be shared by every worker of the invocation, including
 *  the replacement Playwright spawns when a sample times out:
 *  `pid-${process.pid}` scoped it to one worker, so a replacement
 *  worker's gate saw none of the dead worker's samples (main run
 *  43208388072 attempt 1). The Playwright runner is every worker's
 *  parent, so the parent's pid is the invocation id. PERF_BATCH
 *  overrides it (CI sets it from run id + attempt + pass; it also
 *  exercises the gate against a hand-built file). */
export function batchId(
  env: NodeJS.ProcessEnv,
  proc: { pid: number; ppid: number },
): string {
  return env.PERF_BATCH ?? `run-${proc.ppid}`;
}

export function medianOf(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Evaluates the owner gates against `lines` (a parsed
 *  results.jsonl) for the given batch/profile/label. `filtered` is
 *  true on a workflow_dispatch run with `scenarios` set (owner
 *  instruction, v1.0 Task 19, 2026-11-19): a gated scenario that did
 *  not run at all is reported `not run (filtered)` instead of FAIL.
 *  A scenario that ran but produced no successful sample — or that is
 *  missing on an unfiltered run — still FAILs. The filtered exception
 *  never covers the artifact itself: zero lines for this batch/profile
 *  means results.jsonl is absent, empty or stale, and is a failure
 *  (owner decision, v1.2 Task 19). Returns the gates.md markdown and
 *  the failure list — empty means pass. */
export function evaluateGates(
  lines: PerfLine[],
  opts: {
    batch: string;
    profile: string;
    label: string;
    filtered?: boolean;
  },
): { markdown: string; failures: string[] } {
  const mine = lines.filter(
    (l) => l.batch === opts.batch && l.profile === opts.profile,
  );

  const out = [
    '### Perf gates — owner thresholds ([PR #52](https://github.com/dorrabbkhan/Epiora/pull/52#issuecomment-6807191386))',
    '',
    'A scenario passes when the median `ms` of its successful samples is ≤ the threshold.',
    '',
  ];
  const failures: string[] = [];
  if (mine.length === 0) {
    const missing =
      `perf results artifact: no lines for batch ${opts.batch} (${opts.profile})`;
    failures.push(missing);
    out.push(`**FAIL:** ${missing}.`, '');
  }

  const rowGatesApply = opts.label === '1m';
  if (!rowGatesApply) {
    out.push(
      `Not evaluated for the CSV-row gates — scenarios are \`*_${opts.label}\`; ` +
        'those owner thresholds apply to the `1m` names only. ' +
        '`legacy_import_large` and `logistic_large` are row-independent and are still evaluated.',
      '',
    );
  }

  out.push('| scenario | ok | failed | skipped | median ms | threshold ms | verdict |');
  out.push('|---|---|---|---|---|---|---|');
  for (const [name, limit] of Object.entries(GATES)) {
    if (!rowGatesApply && ROW_LABEL_GATES.has(name)) continue;
    if (
      opts.filtered === true &&
      !mine.some((l) => l.scenario === name)
    ) {
      out.push(`| ${name} | — | — | — | — | ${limit} | not run (filtered) |`);
      continue;
    }
    const ok = mine
      .filter(
        (l) =>
          l.scenario === name &&
          l.error === undefined &&
          l.skipped === undefined &&
          typeof l.ms === 'number',
      )
      .map((l) => l.ms as number);
    const failed = mine.filter(
      (l) => l.scenario === name && l.error !== undefined,
    ).length;
    const skippedN = mine.filter(
      (l) => l.scenario === name && l.skipped !== undefined,
    ).length;
    if (ok.length === 0) {
      failures.push(`${name}: no successful sample`);
      out.push(`| ${name} | 0 | ${failed} | ${skippedN} | — | ${limit} | FAIL |`);
      continue;
    }
    const med = medianOf(ok);
    const pass = med <= limit;
    if (!pass) failures.push(`${name}: median ${med} ms > ${limit} ms`);
    out.push(
      `| ${name} | ${ok.length} | ${failed} | ${skippedN} | ${med} | ${limit} | ${pass ? 'PASS' : 'FAIL'} |`,
    );
  }
  return { markdown: `${out.join('\n')}\n`, failures };
}
