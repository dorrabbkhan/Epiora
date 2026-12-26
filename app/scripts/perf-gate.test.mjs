// Tests for the perf gate's batch id and evaluation
// (app/perf/gate-eval.ts, used by app/perf/perf.spec.ts).
//
// The bug these pin down — main run
// https://github.com/dorrabbkhan/Epiora/actions/runs/43208388072
// attempt 1: samples 1–4 passed under the first Playwright worker,
// sample 5 hit the 1,800,000 ms test timeout, Playwright replaced
// the worker, and the gate test ran in the new process. With
// `pid-${process.pid}` batch ids the gate saw none of the dead
// worker's samples and reported "import_1m: no successful sample;
// open_tables_1m: no successful sample". The batch id must be one
// per Playwright invocation — every worker shares the runner as its
// parent process, so ppid is the invocation id.
//
// Run: `node --test app/scripts` (check-app.sh runs this lane).

import assert from 'node:assert/strict';
import test from 'node:test';
import { batchId, evaluateGates } from '../perf/gate-eval.ts';

test('gate counts samples recorded by an earlier worker of the same invocation', () => {
  // Worker 1 records its samples and dies on a timeout; Playwright's
  // replacement worker — a different pid, the same parent runner —
  // runs the gate. Its samples must still count.
  const worker1 = { pid: 11_111, ppid: 4_242 };
  const gateWorker = { pid: 22_222, ppid: 4_242 };
  const recorded = batchId({}, worker1);
  const gateBatch = batchId({}, gateWorker);
  assert.notEqual(
    worker1.pid,
    gateWorker.pid,
    'the scenario requires distinct worker pids',
  );

  const lines = [
    { batch: recorded, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch: recorded, profile: 'persistent', run: 2, scenario: 'import_1m', ms: 62_000 },
    { batch: recorded, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
    { batch: recorded, profile: 'persistent', run: 2, scenario: 'open_tables_1m', ms: 2_100 },
    { batch: recorded, profile: 'persistent', run: 1, scenario: 'means_1m', ms: 2_100 },
    { batch: recorded, profile: 'persistent', run: 2, scenario: 'means_1m', ms: 2_200 },
    { batch: recorded, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 2_500 },
    { batch: recorded, profile: 'persistent', run: 2, scenario: 'legacy_import_large', ms: 2_600 },
    { batch: recorded, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 1_800 },
    { batch: recorded, profile: 'persistent', run: 2, scenario: 'logistic_large', ms: 1_900 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch: gateBatch,
    profile: 'persistent',
    label: '1m',
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| import_1m \| 2 \|/);
  assert.match(markdown, /\| open_tables_1m \| 2 \|/);
  assert.match(markdown, /\| means_1m \| 2 \|/);
  assert.match(markdown, /\| legacy_import_large \| 2 \|/);
  assert.match(markdown, /\| logistic_large \| 2 \|/);
});

test('batch id is per-invocation; stale runs are still excluded', () => {
  const invocation = { pid: 10, ppid: 100 };
  const nextInvocation = { pid: 10, ppid: 101 }; // pid reuse, new runner
  assert.notEqual(batchId({}, invocation), batchId({}, nextInvocation));

  // A stale line from another invocation never counts.
  const batch = batchId({}, invocation);
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'means_1m', ms: 2_100 },
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 2_500 },
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 1_800 },
    // If this stale line were counted, import_1m's median would
    // move above the 89,550 ms threshold.
    { batch: batchId({}, nextInvocation), profile: 'persistent', run: 9, scenario: 'import_1m', ms: 9_000_000 },
    { batch: 'pid-777', profile: 'persistent', run: 9, scenario: 'import_1m', ms: 9_000_000 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| import_1m \| 1 \|/);
});

test('PERF_BATCH overrides the invocation id', () => {
  assert.equal(
    batchId({ PERF_BATCH: 'ci-1-x1' }, { pid: 10, ppid: 100 }),
    'ci-1-x1',
  );
});

test('filtered run reports a gated scenario it did not run instead of failing', () => {
  // workflow_dispatch with `scenarios` set (owner instruction, v1.0
  // Task 19): a gated scenario absent from results.jsonl is reported
  // `not run (filtered)` — it is a skip of the dispatch, not a
  // product failure. Scenarios that ran are evaluated normally.
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| means_1m \| — \| — \| — \| — \| 3173 \| not run \(filtered\) \|/);
  assert.match(markdown, /\| legacy_import_large \| — \| — \| — \| — \| 5343 \| not run \(filtered\) \|/);
  assert.match(markdown, /\| logistic_large \| — \| — \| — \| — \| 2932 \| not run \(filtered\) \|/);
});

test('unfiltered run fails a missing gated scenario, as before', () => {
  // Push to main always measures everything; a missing gated
  // scenario in the results can only mean it never ran, which is a
  // real failure.
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 2_500 },
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 1_800 },
  ];
  const { failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
  });
  assert.deepEqual(failures, ['means_1m: no successful sample']);
});

test('filtered run still fails a scenario that ran but produced no success', () => {
  // `import_1m` ran as means_1m's fixture but failed every sample:
  // "ran" is any recorded line — only a scenario with no lines at all
  // gets `not run (filtered)`.
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', error: 'sql: IOERR' },
    { batch, profile: 'persistent', run: 2, scenario: 'import_1m', error: 'sql: IOERR' },
    { batch, profile: 'persistent', run: 1, scenario: 'means_1m', skipped: 'import_1m failed' },
  ];
  const { failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(
    failures,
    ['import_1m: no successful sample', 'means_1m: no successful sample'].sort(),
    failures.join('; '),
  );
});

test('unfiltered run fails when legacy_import_large is missing', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'means_1m', ms: 2_100 },
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 1_800 },
  ];
  const { failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
  });
  assert.deepEqual(failures, ['legacy_import_large: no successful sample']);
});

test('filtered dispatch listing legacy_import_large evaluates its gate', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 3_000 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| legacy_import_large \| 1 \| 0 \| 0 \| 3000 \| 5343 \| PASS \|/);
});

test('legacy_import_large passes at the owner threshold', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 5_343 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| legacy_import_large \| 1 \| 0 \| 0 \| 5343 \| 5343 \| PASS \|/);
});

test('legacy_import_large fails above the owner threshold', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 5_344 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, ['legacy_import_large: median 5344 ms > 5343 ms']);
  assert.match(markdown, /\| legacy_import_large \| 1 \| 0 \| 0 \| 5344 \| 5343 \| FAIL \|/);
});

test('legacy_import_large is gated at a non-1m row label', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 5_344 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '100k',
    filtered: true,
  });
  assert.deepEqual(failures, ['legacy_import_large: median 5344 ms > 5343 ms']);
  assert.match(markdown, /\| legacy_import_large \| 1 \| 0 \| 0 \| 5344 \| 5343 \| FAIL \|/);
});

test('unfiltered run fails when logistic_large is missing', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'import_1m', ms: 60_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'open_tables_1m', ms: 2_000 },
    { batch, profile: 'persistent', run: 1, scenario: 'means_1m', ms: 2_100 },
    { batch, profile: 'persistent', run: 1, scenario: 'legacy_import_large', ms: 2_500 },
  ];
  const { failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
  });
  assert.deepEqual(failures, ['logistic_large: no successful sample']);
});

test('filtered dispatch listing logistic_large evaluates its gate', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 2_000 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| logistic_large \| 1 \| 0 \| 0 \| 2000 \| 2932 \| PASS \|/);
});

test('logistic_large passes at the owner threshold', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 2_932 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [], failures.join('; '));
  assert.match(markdown, /\| logistic_large \| 1 \| 0 \| 0 \| 2932 \| 2932 \| PASS \|/);
});

test('logistic_large fails above the owner threshold', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 2_933 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, ['logistic_large: median 2933 ms > 2932 ms']);
  assert.match(markdown, /\| logistic_large \| 1 \| 0 \| 0 \| 2933 \| 2932 \| FAIL \|/);
});

test('logistic_large is gated at a non-1m row label', () => {
  const batch = 'ci-1-x1';
  const lines = [
    { batch, profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 2_933 },
  ];
  const { markdown, failures } = evaluateGates(lines, {
    batch,
    profile: 'persistent',
    label: '100k',
    filtered: true,
  });
  assert.deepEqual(failures, ['logistic_large: median 2933 ms > 2932 ms']);
  assert.match(markdown, /\| logistic_large \| 1 \| 0 \| 0 \| 2933 \| 2932 \| FAIL \|/);
});

test('a filtered invocation with no current-batch lines fails as a missing perf artifact', () => {
  // The filtered-dispatch exception covers a scenario the filter did
  // not run; it must never turn an absent or stale results.jsonl into
  // a pass (owner decision, v1.2 Task 19).
  const { failures } = evaluateGates([], {
    batch: 'ci-1-x1',
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [
    'perf results artifact: no lines for batch ci-1-x1 (persistent)',
  ]);
});

test('a filtered invocation with only stale-batch lines fails as a missing perf artifact', () => {
  const lines = [
    { batch: 'stale-batch', profile: 'persistent', run: 1, scenario: 'logistic_large', ms: 2_000 },
  ];
  const { failures } = evaluateGates(lines, {
    batch: 'ci-1-x1',
    profile: 'persistent',
    label: '1m',
    filtered: true,
  });
  assert.deepEqual(failures, [
    'perf results artifact: no lines for batch ci-1-x1 (persistent)',
  ]);
});
