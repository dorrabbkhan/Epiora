// Tests for the v1.1 validation report (v1.1 plan Task 21, spec §9):
// statistics and the EI7 command corpus, golden imports, SQL Server,
// R export over working views, every v1.0 + v1.1 gate, desktop,
// axe and the pending adviser sign-off — every measured number parsed
// from run output, with missing measurements reported rather than
// invented.
//
// Run: `node --test app/scripts`.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildReportV11 } from './validation-report.mjs';
import {
  buildV11Input,
  V11_ATTEMPT1_PERF_LOG,
  V11_ATTEMPT2_PERF_LOG,
  V11_DESKTOP_URL,
  V11_ENGINE_JSON,
  V11_ENGINE_JOB_LOG,
  V11_ENGINE_URL,
  V11_GATES_FAIL_MD,
  V11_LEGACY_MDB_LOG,
  V11_LEGACY_URL,
  V11_R_EXPORT_URL,
  V11_SHA,
  V11_SQLSERVER_LOG,
  V11_URL,
} from './validation-report-v1.1.fixtures.mjs';

const report = buildReportV11(buildV11Input());

test('report_lists_every_v1_0_and_v1_1_gate', () => {
  const gates = [
    { name: 'first load', threshold: '5,000,000', measured: '781,385' },
    { name: 'import-wasm', threshold: '573,616', measured: '521,469' },
    { name: 'engine wasm', threshold: '409,600', measured: '145,123' },
    { name: 'import_1m', threshold: '89,550', measured: '71,621.8' },
    { name: 'open_tables_1m', threshold: '2,874', measured: '2,263.3' },
    { name: 'means_1m', threshold: '3,173', measured: '2,102.4' },
    { name: 'legacy_import_large', threshold: '5,343', measured: '2,603.3' },
    { name: 'epiora-legacy-wasm', threshold: '149,340', measured: '135,739' },
    { name: 'epiora-lang-wasm', threshold: '257,988', measured: '234,523' },
    { name: 'mdb module', threshold: '51,487', measured: '46,806' },
  ];
  for (const g of gates) {
    const row = report.split('\n').find((l) => l.startsWith('|') && l.includes(g.name));
    assert.ok(row !== undefined, `gate row for ${g.name} missing:\n${report}`);
    assert.ok(row.includes(g.threshold), `${g.name}: threshold missing from ${row}`);
    assert.ok(row.includes(g.measured), `${g.name}: measured missing from ${row}`);
    assert.ok(row.includes('PASS'), `${g.name}: verdict missing from ${row}`);
  }
});

test('report_renders_statistics_command_corpus_and_provenance', () => {
  assert.match(report, /# Epiora v1\.1 validation report/);
  for (const url of [V11_URL, V11_ENGINE_URL, V11_R_EXPORT_URL, V11_DESKTOP_URL, V11_LEGACY_URL]) {
    assert.ok(report.includes(url), `${url} missing`);
  }
  assert.ok(report.includes(`\`${V11_SHA}\``));

  for (const s of V11_ENGINE_JSON.statistics) {
    const row = report.split('\n').find((l) => l.startsWith('|') && l.includes(s.id));
    assert.ok(row !== undefined, `statistic row for ${s.id} missing`);
    assert.ok(row.includes(s.method), `${s.id}: method missing`);
    assert.ok(row.includes(s.class), `${s.id}: class missing`);
    assert.ok(row.includes(`| ${s.cases} |`), `${s.id}: cases missing`);
    for (const ref of Object.values(s.references)) assert.ok(row.includes(ref), `${s.id}: ${ref} missing`);
  }
  assert.ok(report.includes('1.20e-10'), 'worst_error not rendered');

  for (const program of [
    'select_sort',
    'define_assign_if',
    'recode',
    'merge_relate',
    'delete_set',
    'functions_date',
    'functions_text_math',
  ]) {
    const row = report.split('\n').find((l) => l.startsWith(`| \`${program}\``));
    assert.ok(row !== undefined, `command corpus row for ${program} missing:\n${report}`);
    assert.ok(row.includes('Epi Info 7'), `${program}: reference missing`);
    assert.ok(row.includes('ei7_display'), `${program}: tolerance missing`);
    assert.ok(row.includes('PASS'), `${program}: result missing`);
  }
  assert.ok(
    report.includes('not reported by run 46687790714'),
    'command worst-error fallback missing — the run does not emit per-command errors',
  );
});

test('report_renders_legacy_sqlserver_r_export_desktop_and_signoff', () => {
  for (const text of [
    'every_ei7_sample_matches_golden',
    'sqlite_copy_matches_access',
    'every_ei3_sample_matches_golden',
    'sqlserver_copy_matches_access_hashes',
    'connection_not_persisted',
  ]) {
    assert.ok(report.includes(text), `${text} missing`);
  }
  assert.ok(report.split('\n').some((l) => l.startsWith('| Epi Info 7 golden imports') && l.includes('| 9 passed / 0 failed | PASS |')));
  assert.ok(report.split('\n').some((l) => l.startsWith('| Epi Info 3.5.x golden imports') && l.includes('| 3 passed / 0 failed | PASS |')));
  assert.ok(report.split('\n').some((l) => l.startsWith('| SQL Server copy matches Access hashes') && l.includes('| 3 passed / 0 failed | PASS |')));

  assert.ok(report.includes('141'));
  assert.ok(report.includes('8,988'));
  assert.ok(report.includes('Working-view artifact check: PASS'));
  for (const name of ['freq_agegrp', 'tables_agegrp_vanilla', 'means_age_sex']) {
    assert.ok(report.includes(name), `working-view case ${name} missing`);
  }

  for (const os of ['ubuntu-24.04', 'windows-latest', 'macos-latest']) {
    assert.ok(report.includes(`epiora-desktop-${os}-${V11_SHA}`), `desktop artifact ${os} missing`);
  }
  assert.ok(report.includes('PASSED'));

  for (const engine of ['chromium', 'firefox', 'webkit']) {
    const row = report.split('\n').find((l) => l.startsWith(`| ${engine} |`));
    assert.ok(row !== undefined, `axe row for ${engine} missing`);
    assert.ok(row.includes('| 2 | 2 | 4 | 0 |'), `axe counts wrong for ${engine}: ${row}`);
  }
  assert.match(report, /adviser sign-off:\s*\**\s*pending/i);
  assert.ok(!/sign-off:\s*\**\s*(approved|complete|done|signed)/i.test(report));
});

test('report_escapes_pipes_in_interpolated_table_cells', () => {
  const input = buildV11Input();
  input.engineRun.validationJson = {
    ...input.engineRun.validationJson,
    statistics: [{
      id: 'calc.dose_response.xmh.cc.value',
      method: 'a|b',
      class: 'closed_form',
      references: { r: 'R 4.6.2' },
      cases: 1,
      worst_error: 0,
    }],
  };
  const out = buildReportV11(input);
  const row = out.split('\n').find((l) => l.includes('calc.dose_response.xmh.cc.value'));
  assert.ok(row !== undefined, 'statistics row missing');
  assert.ok(row.includes('a\\|b'), `pipe was not escaped: ${row}`);
  const columns = (line) => line.split(/(?<!\\)\|/).length;
  const header = out.split('\n').find((l) => l.startsWith('| Statistic |'));
  assert.equal(columns(row), columns(header), `column count changed: ${row}`);
});

test('r_export_without_comparison_output_is_not_reported', () => {
  const input = buildV11Input();
  const out = buildReportV11({
    ...input,
    rExportRun: { ...input.rExportRun, jobLog: 'r-export: ran 141 scripts\n' },
  });
  assert.ok(
    out.includes('mismatches: **not reported by run 46687790564**'),
    `missing comparison output rendered as a count:\n${out}`,
  );
  assert.ok(!out.includes('mismatches: **0**'), 'zero mismatches invented without comparison output');
});

test('failed_golden_imports_and_sqlserver_render_fail', () => {
  const input = buildV11Input();
  const mdbFailure = V11_LEGACY_MDB_LOG
    .replace('test every_ei7_sample_matches_golden ... ok', 'test every_ei7_sample_matches_golden ... FAILED')
    .replace('test result: ok. 9 passed; 0 failed', 'test result: FAILED. 8 passed; 1 failed');
  const sqlFailure = V11_SQLSERVER_LOG
    .replace('test sqlserver_copy_matches_access_hashes ... ok', 'test sqlserver_copy_matches_access_hashes ... FAILED')
    .replace('test result: ok. 3 passed; 0 failed', 'test result: FAILED. 2 passed; 1 failed');
  const failed = buildReportV11({
    ...input,
    legacyRun: {
      ...input.legacyRun,
      conclusion: 'failure',
      mdbConclusion: 'failure',
      sqlserverConclusion: 'failure',
      mdbJobLog: mdbFailure,
      sqlserverJobLog: sqlFailure,
    },
  });
  const ei7Row = failed.split('\n').find((l) => l.startsWith('| Epi Info 7 golden imports'));
  const sqlRow = failed.split('\n').find((l) => l.startsWith('| SQL Server copy matches Access hashes'));
  assert.ok(ei7Row.includes('| 8 passed / 1 failed |'), ei7Row);
  assert.ok(ei7Row.endsWith('| FAIL |'), ei7Row);
  assert.ok(sqlRow.includes('| 2 passed / 1 failed |'), sqlRow);
  assert.ok(sqlRow.endsWith('| FAIL |'), sqlRow);

  const absent = buildReportV11({
    ...input,
    legacyRun: {
      ...input.legacyRun,
      conclusion: 'failure',
      mdbConclusion: 'failure',
      sqlserverConclusion: 'failure',
      mdbJobLog: '',
      sqlserverJobLog: '',
    },
  });
  for (const prefix of ['| Epi Info 7 golden imports', '| Epi Info 3.5.x golden imports', '| SQL Server copy matches Access hashes']) {
    const row = absent.split('\n').find((l) => l.startsWith(prefix));
    assert.ok(row.endsWith('| FAIL |'), `${prefix} did not render the job failure: ${row}`);
  }
});

test('failed_command_corpus_and_working_views_render_fail', () => {
  const input = buildV11Input();
  const failedCommands = buildReportV11({
    ...input,
    engineRun: {
      ...input.engineRun,
      conclusion: 'failure',
      jobLog: V11_ENGINE_JOB_LOG.replace(
        'test every_reference_program_step_matches ... ok',
        'test every_reference_program_step_matches ... FAILED',
      ),
    },
  });
  const commandRow = failedCommands.split('\n').find((l) => l.startsWith('| `select_sort`'));
  assert.ok(commandRow.endsWith('| FAIL |'), commandRow);

  const failedViews = buildReportV11({
    ...input,
    rExportRun: { ...input.rExportRun, conclusion: 'failure' },
  });
  assert.ok(failedViews.includes('Working-view artifact check: FAIL'), failedViews);
});

test('report_renders_failed_gate_and_earlier_attempt_facts', () => {
  const out = buildReportV11(buildV11Input({
    gatesMd: V11_GATES_FAIL_MD,
    earlierAttempts: [
      { attempt: 1, conclusion: 'failure', perfJobLog: V11_ATTEMPT1_PERF_LOG },
      { attempt: 2, conclusion: 'failure', perfJobLog: V11_ATTEMPT2_PERF_LOG },
    ],
  }));
  const gate = out.split('\n').find((l) => l.startsWith('| `legacy_import_large`'));
  assert.ok(gate.includes('3,311.6'), gate);
  assert.ok(gate.endsWith('| FAIL |'), gate);
  assert.ok(out.includes('curl: (22) The requested URL returned error: 618'), out);
  assert.ok(
    out.includes('`legacy_import_large` median 3,311.6 ms > threshold 3,255 ms'),
    out,
  );
});

test('report_marks_missing_measurements_not_reported', () => {
  const missing = buildReportV11(buildV11Input({
    gatesMd: '',
    summaryMd: '',
    appJobLog: '',
    importRun: { id: 46687790683, url: 'import-url', conclusion: 'failure', jobLog: '' },
    engineRun: {
      id: 46687790714,
      url: V11_ENGINE_URL,
      conclusion: 'failure',
      validationMd: '',
      validationJson: { engine_version: '1.0.0', commit: V11_SHA, run_url: V11_ENGINE_URL, statistics: [] },
      jobLog: '',
      parity: {},
    },
    rExportRun: { id: 46687790564, url: V11_R_EXPORT_URL, conclusion: 'failure', jobLog: '' },
    legacyRun: { id: 46688044438, url: V11_LEGACY_URL, conclusion: 'failure', mdbJobLog: '', sqlserverJobLog: '' },
  }));
  const missingLegacyGate = missing.split('\n').find((l) => l.startsWith('| `legacy_import_large`'));
  assert.ok(missingLegacyGate.includes('≤ 5,343 ms'), missingLegacyGate);
  assert.ok(missing.includes('not reported by run 46687790438'), missing);
  assert.ok(missing.includes('not reported by run 46687790714'), missing);
  assert.ok(missing.includes('not reported by run 46688044438'), missing);
  assert.ok(!/\bNaN\b|undefined/.test(missing), 'missing data rendered as NaN/undefined');
});
