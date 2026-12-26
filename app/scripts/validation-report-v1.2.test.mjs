// Tests for the v1.2 validation report (v1.2 plan Task 21, platform spec §12.10):
// regression statistics, the checked EI7 comparison, tool and bridge
// evidence, every v1.0–v1.2 gate, and missing measurements reported
// rather than invented.
//
// Run: `node --test app/scripts`.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildReportV12,
  validateV12Input,
} from './validation-report-v1.2.mjs';
import {
  buildV12Input,
  V12_BRIDGE_SHA,
  V12_BRIDGE_URL,
  V12_DECISIONS_MD,
  V12_EI7_COMPARISON_LOG,
  V12_EI7_ROWS,
  V12_ENGINE_JSON,
  V12_ENGINE_URL,
  V12_R_EXPORT_SHA,
  V12_R_EXPORT_URL,
  V12_SHA,
  V12_TOOLS_SHA,
  V12_TOOLS_TEST_LOG,
  V12_TOOLS_URL,
  V12_URL,
} from './validation-report-v1.2.fixtures.mjs';

const report = buildReportV12(buildV12Input());
const lines = report.split('\n');
const rowStarting = (prefix) => lines.find((l) => l.startsWith(prefix));

test('report_lists_every_v1_0_v1_1_and_v1_2_gate', () => {
  const gates = [
    ['first load', '5,000,000', '1,067,530'],
    ['import-wasm', '573,616', '538,275'],
    ['engine wasm', '409,600', '145,123'],
    ['`import_1m`', '89,550', '70,833.9'],
    ['`open_tables_1m`', '2,874', '2,376.5'],
    ['`means_1m`', '3,173', '2,034.3'],
    ['`legacy_import_large`', '5,343', '3,242.1'],
    ['`logistic_large`', '2,932', '1,820.4'],
    ['epiora-legacy-wasm', '149,340', '135,701'],
    ['epiora-lang-wasm', '257,988', '237,842'],
    ['epiora-bridge-wasm', '332,507', '302,279'],
    ['epiora-model-wasm', '359,643', '326,993'],
    ['mdb module', '51,487', '46,806'],
  ];
  for (const [name, threshold, measured] of gates) {
    const row = lines.find((l) => l.startsWith('|') && l.includes(name));
    assert.ok(row !== undefined, `gate row for ${name} missing:\n${report}`);
    assert.ok(row.includes(threshold), `${name}: threshold missing from ${row}`);
    assert.ok(row.includes(measured), `${name}: measured missing from ${row}`);
    assert.ok(row.endsWith('| PASS |'), `${name}: PASS verdict missing from ${row}`);
  }
});

test('report_renders_regression_statistics_and_run_provenance', () => {
  assert.match(report, /# Epiora v1\.2 validation report/);
  for (const url of [V12_URL, V12_ENGINE_URL, V12_R_EXPORT_URL, V12_TOOLS_URL, V12_BRIDGE_URL]) {
    assert.ok(report.includes(url), `${url} missing`);
  }
  for (const sha of [V12_SHA, V12_TOOLS_SHA, V12_BRIDGE_SHA, V12_R_EXPORT_SHA]) {
    assert.ok(report.includes(`\`${sha}\``), `${sha} missing`);
  }

  const regression = V12_ENGINE_JSON.statistics.filter((s) =>
    s.id.startsWith('regress.') || s.id.startsWith('logistic.'));
  assert.ok(regression.length >= 2, 'fixture must contain regression statistics');
  for (const s of regression) {
    const row = lines.find((l) => l.startsWith(`| ${s.id} |`));
    assert.ok(row !== undefined, `statistic row for ${s.id} missing:\n${report}`);
    assert.ok(row.includes(s.method), `${s.id}: method missing`);
    assert.ok(row.includes(s.class), `${s.id}: class missing`);
    assert.ok(row.includes(`| ${s.cases} |`), `${s.id}: cases missing`);
    for (const ref of Object.values(s.references)) assert.ok(row.includes(ref), `${s.id}: ${ref} missing`);
  }
  assert.ok(!lines.some((l) => l.startsWith('| two_by_two.odds_ratio.mle |')),
    'the v1.2 new-statistics table must not duplicate pre-v1.2 rows');
  assert.ok(report.includes('9.24e-12'), 'worst_error not rendered');
});

test('ei7_regression_comparison_lists_rows_and_six_accepted_choices', () => {
  assert.equal(validateV12Input(buildV12Input()).length, 0);
  assert.ok(report.includes('exits non-zero by design'), 'non-zero-by-design note missing');
  assert.ok(report.includes('test result: FAILED. 0 passed; 1 failed'), 'harness result missing');
  for (const choice of [
    'explicit type-only classification and deterministic reference ordering',
    'R-style pivot-drop and `aliased` cells',
    'explicit `separation` undefined coefficient cells plus finite global diagnostics',
    'R-converged coefficients plus Epiora',
    'rank-aware Rao score test and estimable-rank df',
    'Wald limits only for v1.2',
  ]) {
    assert.ok(report.includes(choice), `accepted choice missing: ${choice}`);
  }
  for (const [key, , statistic, term, engine, ei7] of V12_EI7_ROWS) {
    const row = lines.find((l) =>
      l.startsWith(`| ${key} `) && l.includes(`| ${statistic} | ${term} | ${engine} | ${ei7} |`));
    assert.ok(row !== undefined, `comparison row missing for ${key} ${statistic} ${term}:\n${report}`);
    assert.ok(row.endsWith('| match |'), `comparison row is not a match: ${row}`);
  }
  assert.ok(rowStarting('## Epi Info 7 regression comparison') !== undefined);
});

test('ei7_regression_comparison_rejects_extra_changed_missing_and_unterminated_output', () => {
  const withExtra = buildV12Input({
    ei7RegressionLog: `${V12_EI7_COMPARISON_LOG}\ncase=ei7/regress/L8 statistic=coef term=(intercept) engine=1 ei7=1`,
  });
  assert.ok(validateV12Input(withExtra).some((e) => e.includes('not in the Task 7 table')));

  const changed = buildV12Input({
    ei7RegressionLog: V12_EI7_COMPARISON_LOG.replace('23.454545454536753', '23.454545454536754'),
  });
  assert.ok(validateV12Input(changed).some((e) => e.includes('changed engine value')));

  const missingRow = buildV12Input({
    ei7RegressionLog: V12_EI7_COMPARISON_LOG.split('\n').filter((l) => !l.includes('or_ci_lower')).join('\n'),
  });
  assert.ok(validateV12Input(missingRow).some((e) => e.includes('no longer measured')));

  const noHarness = buildV12Input({
    ei7RegressionLog: V12_EI7_COMPARISON_LOG.split('\n').filter((l) => !l.startsWith('test result:')).join('\n'),
  });
  assert.ok(validateV12Input(noHarness).some((e) => e.includes('harness result line')));
  const failedReport = buildReportV12(noHarness);
  assert.ok(failedReport.includes('| Epi Info 7 regression comparison | FAIL |'),
    'a compile-error-shaped log must render FAIL');
});

test('tools_equivalence_conformance_and_npx_smoke_are_per_os', () => {
  for (const name of [
    'tool_result_equals_engine_bytes',
    'regression_corpus_json_equals_engine_bytes',
    'sdk_conformance_official_client',
    'no_network_calls',
    'r_script_present_where_contract_says',
    'outputs_validate_against_task10_schemas',
  ]) {
    const row = lines.find((l) => l.startsWith(`| \`${name}\` |`));
    assert.ok(row !== undefined, `tools row for ${name} missing`);
    assert.equal((row.match(/PASS/g) ?? []).length, 3, `${name} is not PASS on three OS legs: ${row}`);
  }
  for (const os of ['ubuntu-24.04', 'windows-latest', 'macos-latest']) {
    const totals = lines.find((l) => l.startsWith(`| ${os} | 59 | 59 | 0 |`));
    assert.ok(totals !== undefined, `tools pass/fail totals missing for ${os}`);
    const smoke = lines.find((l) => l.startsWith(`| ${os} | npx_smoke |`));
    assert.ok(smoke !== undefined, `npx smoke row missing for ${os}`);
    assert.ok(smoke.endsWith('| PASS |'), smoke);
  }

  const input = buildV12Input();
  input.toolsRun.testJobs[0].log = V12_TOOLS_TEST_LOG
    .split('\n')
    .filter((l) => !l.includes('no_network_calls'))
    .join('\n');
  const out = buildReportV12(input);
  const row = out.split('\n').find((l) => l.startsWith('| `no_network_calls` |'));
  assert.ok(row.includes('missing'), `missing test rendered as pass: ${row}`);
  assert.ok(!row.startsWith('| `no_network_calls` | PASS |'), 'missing test rendered as passed');
});

test('bridge_goldens_engine_tests_and_live_smoke_are_reported_truthfully', () => {
  for (const text of [
    'pull_replays_recorded_responses_to_golden',
    'open_file_imports_kobo_export_with_xlsform_companion',
    'open_file_infers_odk_zip_export_with_xlsform_companion',
    'open_file_imports_redcap_raw_export_with_dictionary_companion',
    'select_multiple_space_separated_splits_to_choice_fields',
    'redcap_date_mdy_parses_by_validation',
    '14 passed / 0 failed',
    '3 passed / 0 failed',
    '9 tests',
  ]) {
    assert.ok(report.includes(text), `${text} missing`);
  }
  const live = lines.find((l) => l.startsWith('| live-smoke |'));
  assert.ok(live !== undefined, 'live-smoke row missing');
  assert.ok(live.includes('not run'), live);
  assert.ok(!live.includes('PASS'), `skipped live smoke rendered as a pass: ${live}`);
});

test('v1_1_golden_import_sqlserver_r_export_desktop_axe_and_signoff_sections_remain', () => {
  for (const text of [
    'every_ei7_sample_matches_golden',
    'sqlserver_copy_matches_access_hashes',
    'r-export: ran',
    'Epi Info 7 command reference corpus',
    'Linux smoke test',
    'chromium',
    'firefox',
    'webkit',
  ]) {
    assert.ok(report.includes(text), `${text} missing`);
  }
  assert.match(report, /adviser sign-off:\s*\**\s*pending/i);
  assert.ok(!/sign-off:\s*\**\s*(approved|complete|done|signed)/i.test(report));
});

test('missing_measurements_are_not_zero_or_pass', () => {
  const input = buildV12Input({
    gatesMd: '',
    summaryMd: '',
    appJobLog: '',
    ei7RegressionLog: '',
    decisionsMd: V12_DECISIONS_MD,
  });
  input.engineRun.jobLog = '';
  input.engineRun.validationMd = '';
  input.toolsRun.testJobs = input.toolsRun.testJobs.map((j) => ({ ...j, log: '' }));
  input.bridgeRun.testJobLog = '';
  const out = buildReportV12(input);
  assert.ok(out.includes('not reported by run 51973687387'), out);
  assert.ok(out.includes('not reported by run 51973687293'), out);
  assert.ok(out.includes('| Epi Info 7 regression comparison | FAIL |'), out);
  assert.ok(!/\bNaN\b|\| undefined \|/.test(out), 'missing data rendered as NaN/undefined');
  const logisticGate = out.split('\n').find((l) => l.startsWith('| `logistic_large`'));
  assert.ok(!logisticGate.endsWith('| PASS |'), logisticGate);
  assert.ok(!logisticGate.includes('| 0 ms |'), logisticGate);
});
