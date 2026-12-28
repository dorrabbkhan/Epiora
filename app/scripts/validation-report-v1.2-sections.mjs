// Section renderers for the v1.2 validation report. Keeping these
// evidence sections separate leaves validation-report-v1.2.mjs under
// the repository's 400-line single-purpose file bound. Every renderer
// receives already-parsed run evidence; missing evidence stays missing.

import { fmt } from './validation-report-shared.mjs';
import {
  epioraBridgeTestSlice,
  liveSmokeState,
  parseCargoNamedTests,
  parseCargoResult,
  parseNodeTestLog,
  parseVitestFileCount,
  V12_EI7_CHOICES,
} from './validation-report-v1.2-parse.mjs';

export const missing = (id) => `not reported by run ${id}`;
export const passfail = (ok) => (ok ? 'PASS' : 'FAIL');
const mdCell = (v) => String(v).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
export const row = (cells) => `| ${cells.map(mdCell).join(' | ')} |`;

const fmtWorst = (s) => {
  if (!('worst_error' in s)) return 'not measured';
  if (s.worst_error === null) return 'inf';
  if (s.worst_error === 0) return '0';
  return Number(s.worst_error).toExponential(2).replace('e+', 'e');
};

// The corpus JSON formats an empty R package list as a trailing colon.
// That separator is punctuation, not evidence, so omit it when empty.
const referenceText = (ref) => String(ref).replace(/:\s*$/, '');

/** Regression-statistics and reference-check evidence from the engine run. */
export function pushRegressionSection(out, { json, eng, engineMissing }) {
  const regressionStats = (json.statistics ?? []).filter((s) => /^regress\.|^logistic\./.test(s.id));
  out.push('## Regression statistics added in v1.2', '');
  if (regressionStats.length === 0) {
    out.push(
      `The engine run’s \`v1.0-validation-json\` artifact did not report regression rows: **${engineMissing}**; regression statistics result: **not reported**.`,
      '',
    );
  } else {
    out.push(
      `Every \`regress.*\` and \`logistic.*\` row emitted by the engine run’s \`v1.0-validation-json\` artifact (${fmt(regressionStats.length)} rows).`,
      '', '| Statistic | Method | Class | References | Cases | Worst relative error |', '|---|---|---|---|---|---|---|',
    );
    for (const s of regressionStats) {
      const refs = Object.values(s.references ?? {}).map(referenceText);
      out.push(row([s.id, s.method, s.class, refs.length === 0 ? '—' : refs.join('; '), s.cases, fmtWorst(s)]));
    }
    out.push('');
  }

  const referenceRows = [];
  if (eng.ei7 !== null) {
    referenceRows.push(row([`Epi Info 7 (${eng.ei7.version}, \`ei7/oswego.json\`)`, eng.ei7.mapped, eng.ei7.mismatches, '`ei7_display`']));
  }
  if (eng.openepi !== null) {
    referenceRows.push(row([`OpenEpi (\`openepi/*.json\`, ${fmt(eng.openepi.calculators)} calculators)`, eng.openepi.mapped, eng.openepi.mismatches, '`openepi_display`']));
  }
  if (referenceRows.length === 0) {
    out.push(
      `Reference-check result: **not reported** — Epi Info 7/OpenEpi mapped-value summaries: ${engineMissing}.`,
      '',
    );
  } else {
    out.push('| reference check | mapped values | mismatches | tolerance |', '|---|---|---|---|', ...referenceRows, '');
  }
}

const ei7AcceptedStatus = 'differs from Epi Info 7 — accepted (v1.2 Task 7)';
const ei7Status = (verdict) => (verdict === 'match' ? ei7AcceptedStatus : verdict);

/** The fail-closed Epi Info 7 regression comparison evidence. */
export function pushEi7Section(out, { ei7, sourceId }) {
  out.push('## Epi Info 7 regression comparison', '');
  out.push(
    'The validation-report job runs the otherwise-ignored `ei7_comparison` harness. It exits non-zero by design:',
    'the mismatch rows are the owner-accepted method differences in the `### v1.2 Task 7` decisions table, so',
    'the renderer — not the shell — decides whether those rows are exactly the accepted rows. The reason recorded',
    'in the Task 7 decision is that Epi Info 7 stops at an earlier coefficient vector. The six accepted choices are:',
    '',
  );
  for (const choice of V12_EI7_CHOICES) out.push(`- ${choice}`);

  const valid = ei7.errors.length === 0;
  const logisticCount = ei7.rows.filter((r) => r.verdict === 'match' && r.case.startsWith('logistic:')).length;
  const regressCount = ei7.rows.filter((r) => r.verdict === 'match' && r.case.startsWith('regress:')).length;
  const summary = valid
    ? `checked — ${logisticCount} LOGISTIC rows and ${regressCount} REGRESS rows differ beyond \`ei7_display\`; this set is exactly the accepted v1.2 Task 7 table`
    : 'FAIL';
  out.push('', '| check | result |', '|---|---|', row(['Epi Info 7 regression comparison', summary]), '');
  out.push(`Harness result: \`${ei7.harness ?? missing(sourceId)}\`; accepted table rows: ${ei7.expectedCount}.`, '');
  out.push('| case (measured output case) | statistic | term | engine | EI7 | status |', '|---|---|---|---|---|---|');
  for (const r of ei7.rows) out.push(row([`${r.case} (\`${r.outputCase}\`)`, r.statistic, r.term, r.engine, r.ei7, ei7Status(r.verdict)]));
  for (const r of ei7.missing) out.push(row([r.case, r.statistic, r.term, r.engine, r.ei7, 'no longer measured']));
  if (ei7.rows.length === 0 && ei7.missing.length === 0) out.push(row(['none', missing(sourceId), '', '', '', 'FAIL']));
  if (ei7.errors.length > 0) {
    out.push('', 'Validation errors:');
    for (const e of ei7.errors) out.push(`- ${e}`);
  }
  out.push('');
}

const cargoEvidence = (result, missingText) => {
  if (result === 'PASS') return 'cargo test status: ok';
  if (result === 'FAIL') return 'cargo test status: FAILED';
  return missingText;
};
const nodeEvidence = (result, missingText) => {
  if (result === 'PASS') return 'node test status: pass';
  if (result === 'FAIL') return 'node test status: fail';
  return missingText;
};
const cargoSuiteResult = (suite) =>
  suite.verdict === 'ok' && suite.passed > 0 && suite.failed === 0 ? 'PASS' : 'FAIL';
const nodeSuiteResult = (totals) =>
  totals.pass > 0 && totals.fail === 0 ? 'PASS' : 'FAIL';

/** Collection-bridge named tests, suite totals and engine-side bridge tests. */
export function pushBridgeSections(out, { bridgeRun, engineRun, sourceId, engineMissing }) {
  const bridgeMissing = missing(bridgeRun?.id ?? sourceId);
  const bridgeCargo = parseCargoResult(bridgeRun?.testJobLog ?? '');
  const bridgeNamed = parseCargoNamedTests(bridgeRun?.testJobLog ?? '');
  const bridgeNode = parseNodeTestLog(bridgeRun?.testJobLog ?? '');
  const client = parseVitestFileCount(bridgeRun?.testJobLog ?? '', 'bridge-client.test.ts');
  const browser = parseVitestFileCount(bridgeRun?.testJobLog ?? '', 'bridge.browser.test.ts');
  const cargoNamed = (name) => {
    const result = bridgeNamed.get(name);
    return [cargoEvidence(result, bridgeMissing), result ?? 'missing'];
  };
  const nodeNamed = (name) => {
    const result = bridgeNode.tests.get(name);
    return [nodeEvidence(result, bridgeMissing), result ?? 'missing'];
  };

  out.push('## Collection bridge goldens', '');
  out.push('| bridge check | measured | result |', '|---|---|---|');
  out.push(row(['recorded API pulls replay to goldens (`pull_replays_recorded_responses_to_golden`)', ...cargoNamed('pull_replays_recorded_responses_to_golden')]));
  out.push(row(['secrets are not logged (`token_never_in_logs_store_or_errors`)', ...cargoNamed('token_never_in_logs_store_or_errors')]));
  out.push(row([
    'cargo bridge suite total (all tests in the bridge test binary)',
    bridgeCargo === null ? bridgeMissing : `${bridgeCargo.passed} passed / ${bridgeCargo.failed} failed`,
    bridgeCargo === null ? 'not reported' : cargoSuiteResult(bridgeCargo),
  ]));
  for (const name of ['open_file_imports_kobo_export_with_xlsform_companion', 'open_file_infers_odk_zip_export_with_xlsform_companion', 'open_file_imports_redcap_raw_export_with_dictionary_companion']) {
    out.push(row([`\`${name}\``, ...nodeNamed(name)]));
  }
  const nodeTotalsMissing = bridgeNode.totals.pass === null || bridgeNode.totals.fail === null;
  out.push(row([
    'node open-file suite total (all open_file golden tests)',
    nodeTotalsMissing ? bridgeMissing : `${bridgeNode.totals.pass} passed / ${bridgeNode.totals.fail} failed`,
    nodeTotalsMissing ? 'not reported' : nodeSuiteResult(bridgeNode.totals),
  ]));
  out.push(row(['bridge IPC client tests', client === null ? bridgeMissing : `${client.tests} tests`, client === null ? 'not reported' : client.passed ? 'PASS' : 'FAIL']));
  out.push(row(['browser re-pull re-import diff tests', browser === null ? bridgeMissing : `${browser.tests} tests`, browser === null ? 'not reported' : browser.passed ? 'PASS' : 'FAIL']));
  const liveSmoke = liveSmokeState(bridgeRun?.liveSmokeSteps, bridgeMissing);
  out.push(row(['live-smoke', liveSmoke.measured, liveSmoke.result]));

  out.push('', '### epiora-bridge tests in the engine run', '');
  const engineBridge = parseCargoNamedTests(epioraBridgeTestSlice(engineRun?.jobLog ?? ''));
  const bridgePass = [...engineBridge.values()].filter((v) => v === 'PASS').length;
  const bridgeFail = [...engineBridge.values()].filter((v) => v === 'FAIL').length;
  out.push(`Measured named tests: ${engineBridge.size === 0 ? engineMissing : `${bridgePass} passed / ${bridgeFail} failed`}.`, '');
  out.push('| test | result |', '|---|---|');
  for (const [name, result] of engineBridge) out.push(row([`\`${name}\``, result]));
  out.push('');
}
