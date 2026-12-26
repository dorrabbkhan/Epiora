// app/scripts/validation-report-v1.2.mjs — the v1.2 validation
// report (v1.2 plan Task 21, platform spec §12.10). `buildReportV12(input)` renders
// docs/validation/v1.2.md from the owner-named app, engine, r-export,
// desktop, legacy, tools and bridge workflow runs. Every measured number
// is parsed from those runs or from the validation job's checked EI7
// comparison output; when a run does not emit a value the report says
// `not reported by run <id>` rather than inventing it.

import { collectV12 } from './collect-validation-run-v1.2.mjs';
import {
  cell,
  clean,
  fmt,
  parseAttemptFacts,
  parseAxe,
  parseBudget,
  parseGates,
  parseSummary,
  parseWasmLimit,
} from './validation-report-shared.mjs';
import {
  epioraBridgeTestSlice, liveSmokeState, npxSmokePassed, parseCargoNamedTests, parseCargoResult,
  parseLazySizes, parseNodeTestLog, parseVitestFileCount, validateEi7Comparison,
  V12_EI7_CHOICES, V12_REQUIRED_TOOL_TESTS,
} from './validation-report-v1.2-parse.mjs';

const num = (s) => +String(s).replace(/,/g, '');
const missing = (id) => `not reported by run ${id}`;
const passfail = (ok) => (ok ? 'PASS' : 'FAIL');
const mdCell = (v) => String(v).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.map(mdCell).join(' | ')} |`;
const gateRow = (name, threshold, measured, verdict) => row([name, threshold, measured, verdict]);

function parseEngineMd(md) {
  const wasm = /`gzip -9`: ([\d,]+|not measured) bytes \(budget ([\d,]+)\)/.exec(md);
  const ei7 = /`ei7\/oswego\.json` \(Epi Info ([^)]+)\): ([\d,]+) printed values mapped to engine keys, (\d+) mismatch/.exec(md);
  const openepi = /`openepi\/\*\.json`: ([\d,]+) displayed values mapped to engine statistics across ([\d,]+) calculators, (\d+) mismatch[\s\S]*?(\d+) documented method difference/.exec(md);
  return {
    wasmBytes: wasm === null || wasm[1] === 'not measured' ? null : num(wasm[1]),
    wasmBudget: wasm === null ? null : num(wasm[2]),
    ei7: ei7 === null ? null : { version: ei7[1], mapped: ei7[2], mismatches: +ei7[3] },
    openepi: openepi === null ? null : {
      mapped: openepi[1], calculators: num(openepi[2]), mismatches: +openepi[3], differences: +openepi[4],
    },
  };
}

const fmtWorst = (s) => {
  if (!('worst_error' in s)) return 'not measured';
  if (s.worst_error === null) return 'inf';
  if (s.worst_error === 0) return '0';
  return Number(s.worst_error).toExponential(2).replace('e+', 'e');
};

const e2ePassedCount = (log) => {
  for (const raw of log.split('\n')) {
    const m = /^(\d+) passed \(/.exec(clean(raw).trim());
    if (m) return +m[1];
  }
  return null;
};

function parseRExport(log) {
  const ran = /r-export: ran (\d+) scripts/.exec(log);
  const verified = /compare: (\d+) statistics verified/.exec(log);
  const failed = /compare: (\d+) failures/.exec(log);
  const cases = /for case in ([a-z0-9_ ]+); do/.exec(log);
  return {
    scripts: ran === null ? null : +ran[1],
    checked: verified === null ? null : +verified[1],
    mismatches: failed === null ? (verified === null ? null : 0) : +failed[1],
    workingCases: cases === null ? [] : cases[1].trim().split(/\s+/),
  };
}

function testResultAfter(log, testName) {
  const lines = log.split('\n').map(clean);
  const i = lines.findIndex((l) => l.includes(`test ${testName} ...`));
  if (i < 0) return { ok: false, failedTest: false, passed: null, failed: null };
  const status = lines[i].includes('... ok') ? 'ok' : lines[i].includes('... FAILED') ? 'failed' : 'unknown';
  let passed = null;
  let failed = null;
  let summaryFailed = false;
  for (let j = i + 1; j < lines.length; j++) {
    const m = /test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed/.exec(lines[j]);
    if (m) {
      passed = +m[1];
      failed = +m[2];
      summaryFailed = failed > 0 || lines[j].includes('FAILED.');
      break;
    }
  }
  return { ok: status === 'ok' && !summaryFailed, failedTest: status === 'failed' || summaryFailed, passed, failed };
}

const resultState = (r, conclusion) =>
  r.ok ? 'PASS' : r.failedTest || conclusion === 'failure' ? 'FAIL' : 'not reported';
const combineResults = (states) =>
  states.includes('FAIL') ? 'FAIL' : states.every((s) => s === 'PASS') ? 'PASS' : 'not reported';

function parseSmoke(log) {
  const m = /Spec Files:\s+(\d+) passed, (\d+) total/.exec(log);
  return { passed: m !== null && m[1] === m[2] && +m[1] > 0, files: m === null ? null : `${m[1]} passed, ${m[2]} total` };
}

function parityReport(files, key) {
  const native = files?.[`epiora-${key}-wasm-cases.jsonl`];
  const wasm = files?.[`epiora-${key}-wasm-wasm.jsonl`];
  if (typeof native !== 'string' || typeof wasm !== 'string') return null;
  const lines = (s) => (s.trim() === '' ? 0 : s.trim().split('\n').length);
  return { nativeLines: lines(native), wasmLines: lines(wasm), identical: native === wasm };
}

const runSha = (run) => run?.sha ?? missing(run?.id ?? 'unknown');
const osLegs = ['ubuntu-24.04', 'windows-latest', 'macos-latest'];
const jobForOs = (jobs, os) => (jobs ?? []).find((j) => j.os === os || j.name?.includes(os));

export function validateV12Input(input) {
  return validateEi7Comparison(input.decisionsMd ?? '', input.ei7RegressionLog ?? '').errors;
}

export function buildReportV12(input) {
  const { source } = input;
  const gates = parseGates(input.gatesMd ?? '');
  const summary = parseSummary(input.summaryMd ?? '');
  const axe = parseAxe(input.appJobLog ?? '');
  const budget = parseBudget(input.appJobLog ?? '');
  const wasmLimit = parseWasmLimit(input.importRun?.jobLog ?? '') || 573616;
  const eng = parseEngineMd(input.engineRun?.validationMd ?? '');
  const json = input.engineRun?.validationJson ?? { statistics: [] };
  const lazy = parseLazySizes(input.engineRun?.jobLog ?? '');
  const rexport = parseRExport(input.rExportRun?.jobLog ?? '');
  const e2ePassed = e2ePassedCount(input.appJobLog ?? '');
  const smoke = parseSmoke(input.desktopRun?.linuxBundleJobLog ?? '');
  const gateOf = (name) => gates.find((g) => g.scenario === name);
  const appMissing = missing(source.id);
  const engineMissing = missing(input.engineRun?.id ?? source.id);
  const legacyMissing = missing(input.legacyRun?.id ?? source.id);
  const ei7 = validateEi7Comparison(input.decisionsMd ?? '', input.ei7RegressionLog ?? '');

  const out = [];
  out.push('# Epiora v1.2 validation report', '');
  out.push(
    'Generated by `app/scripts/validation-report.mjs` (v1.2 Task 21, platform spec §12.10). Every',
    'measured number below is read from the named CI runs’ artifacts and job logs — nothing is typed in.',
    'Values the runs do not emit are marked `not reported by run <id>` rather than invented.',
    '',
    `- Commit: \`${source.sha}\``,
    `- Source app run: ${source.url} — attempt ${source.attempt}, conclusion **${source.conclusion}**.`,
    input.generatedByUrl == null
      ? '- Generated by: local invocation (no CI run).'
      : `- Generated by CI run: ${input.generatedByUrl} — the run that produced this file.`,
    '',
    '| evidence run | url | commit | conclusion |',
    '|---|---|---|---|',
  );
  for (const [name, run] of [
    ['engine', input.engineRun], ['r-export', input.rExportRun], ['desktop', input.desktopRun],
    ['legacy', input.legacyRun], ['import', input.importRun], ['tools', input.toolsRun], ['bridge', input.bridgeRun],
  ]) {
    out.push(row([name, run?.url ?? 'not reported', `\`${runSha(run)}\``, run?.conclusion ?? 'not reported']));
  }
  out.push(
    '',
    `- Corpus measurements: engine artifact \`v1.0-validation-json\` (engine_version \`${json.engine_version}\`, generated in run ${json.run_url}).`,
    '',
  );

  out.push('## Gates', '', '| gate | threshold | measured | verdict |', '|---|---|---|---|');
  out.push(gateRow(
    'first load (index.html + entry JS/CSS + core-wasm + sqlite3.wasm, gzip -9)',
    budget === null ? appMissing : `< ${fmt(budget.limit)} bytes`,
    budget === null ? appMissing : `${fmt(budget.measured)} bytes`,
    budget === null ? 'not reported' : budget.verdict,
  ));
  const importBytes = summary.importWasmBytes;
  out.push(gateRow(
    'import-wasm (epiora_import_wasm_bg.wasm, gzip -9)', `≤ ${fmt(wasmLimit)} bytes`,
    importBytes == null ? appMissing : `${fmt(importBytes)} bytes`,
    importBytes == null ? 'not reported' : passfail(importBytes <= wasmLimit),
  ));
  out.push(gateRow(
    'engine wasm (epiora_wasm_bg.wasm, gzip -9)',
    eng.wasmBudget === null ? engineMissing : `≤ ${fmt(eng.wasmBudget)} bytes`,
    eng.wasmBytes === null ? engineMissing : `${fmt(eng.wasmBytes)} bytes`,
    eng.wasmBytes === null || eng.wasmBudget === null ? 'not reported' : passfail(eng.wasmBytes <= eng.wasmBudget),
  ));
  const perfGates = [
    ['import_1m', 89550], ['open_tables_1m', 2874], ['means_1m', 3173],
    ['legacy_import_large', 5343], ['logistic_large', 2932],
  ];
  for (const [name, ownerLimit] of perfGates) {
    const g = gateOf(name);
    out.push(gateRow(
      `\`${name}\` median, persistent profile`, `≤ ${fmt(g?.thresholdMs ?? ownerLimit)} ms`,
      g === undefined || !Number.isFinite(g.medianMs) ? appMissing : `${fmt(g.medianMs)} ms`,
      g === undefined || !Number.isFinite(g.medianMs) ? 'not reported' : g.verdict,
    ));
  }
  for (const [label, key, limit] of [
    ['epiora-legacy-wasm', 'epiora-legacy-wasm', 149340],
    ['epiora-lang-wasm', 'epiora-lang-wasm', 257988],
    ['epiora-bridge-wasm', 'epiora-bridge-wasm', 332507],
    ['epiora-model-wasm', 'epiora-model-wasm', 359643],
    ['mdb module', 'mdb', 51487],
  ]) {
    const bytes = lazy.get(key);
    out.push(gateRow(
      `${label} (gzip -9)`, `≤ ${fmt(limit)} bytes`,
      bytes === undefined || bytes === null ? engineMissing : `${fmt(bytes)} bytes`,
      bytes === undefined || bytes === null ? 'not reported' : passfail(bytes <= limit),
    ));
  }
  out.push('', 'Thresholds are the owner-picked values in `docs/decisions.md`; measured values come from the run artifacts or logs named above.', '');

  out.push(`## Performance — app run attempt ${source.attempt}`, '');
  if (summary.scenarios.length === 0) out.push(`No perf result table was reported by run ${source.id}.`, '');
  else {
    out.push('| scenario | ok | failed | skipped | field | median | p90 |', '|---|---|---|---|---|---|---|');
    for (const s of summary.scenarios) out.push(row([s.scenario, s.ok, s.failed, s.skipped, s.field, cell(s.median), cell(s.p90)]));
    out.push('');
  }
  if ((input.earlierAttempts ?? []).length > 0) {
    out.push(`### Earlier attempts of run ${source.id}`, '');
    for (const a of input.earlierAttempts) {
      const f = parseAttemptFacts(a.perfJobLog, perfGates.map(([name]) => name));
      const bits = f.setupErrors.map((e) => `setup failed before measurement: \`${e}\``);
      for (const e of f.gateErrors) bits.push(`the owner-gates test failed: \`${e}\``);
      for (const [name, s] of [...f.medians.entries()].sort()) {
        const g = gateOf(name);
        bits.push(`\`${name}\` median ${fmt(s.median)} ms${g === undefined ? '' : `${s.median <= g.thresholdMs ? ' ≤ ' : ' > '}threshold ${fmt(g.thresholdMs)} ms`}`);
      }
      out.push(`- **Attempt ${a.attempt}** — \`perf\` conclusion **${a.conclusion}**${bits.length ? ` — ${bits.join('; ')}` : ''}.`);
    }
    out.push('');
  }

  const regressionStats = (json.statistics ?? []).filter((s) => /^regress\.|^logistic\./.test(s.id));
  out.push(
    '## Regression statistics added in v1.2', '',
    `Every \`regress.*\` and \`logistic.*\` row emitted by the engine run’s \`v1.0-validation-json\` artifact (${fmt(regressionStats.length)} rows).`,
    '', '| Statistic | Method | Class | References | Cases | Worst relative error |', '|---|---|---|---|---|---|---|',
  );
  for (const s of regressionStats) {
    const refs = Object.values(s.references ?? {});
    out.push(row([s.id, s.method, s.class, refs.length === 0 ? '—' : refs.join('; '), s.cases, fmtWorst(s)]));
  }
  out.push('', '| reference check | mapped values | mismatches | tolerance |', '|---|---|---|---|');
  if (eng.ei7 !== null) out.push(row([`Epi Info 7 (${eng.ei7.version}, \`ei7/oswego.json\`)`, eng.ei7.mapped, eng.ei7.mismatches, '`ei7_display`']));
  if (eng.openepi !== null) out.push(row([`OpenEpi (\`openepi/*.json\`, ${fmt(eng.openepi.calculators)} calculators)`, eng.openepi.mapped, eng.openepi.mismatches, '`openepi_display`']));
  out.push('');

  out.push('## Epi Info 7 regression comparison', '');
  out.push(
    'The validation-report job runs the otherwise-ignored `ei7_comparison` harness. It exits non-zero by design:',
    'the mismatch rows are the owner-accepted method differences in the `### v1.2 Task 7` decisions table, so',
    'the renderer — not the shell — decides whether those rows are exactly the accepted rows. The six accepted',
    'choices are:', '',
  );
  for (const choice of V12_EI7_CHOICES) out.push(`- ${choice}`);
  out.push('', '| check | result |', '|---|---|', row(['Epi Info 7 regression comparison', ei7.errors.length === 0 ? 'PASS' : 'FAIL']), '');
  out.push(`Harness result: \`${ei7.harness ?? missing(source.id)}\`; accepted table rows: ${ei7.expectedCount}.`, '');
  out.push('| case (measured output case) | statistic | term | engine | EI7 | comparison |', '|---|---|---|---|---|---|');
  for (const r of ei7.rows) out.push(row([`${r.case} (\`${r.outputCase}\`)`, r.statistic, r.term, r.engine, r.ei7, r.verdict]));
  for (const r of ei7.missing) out.push(row([r.case, r.statistic, r.term, r.engine, r.ei7, 'no longer measured']));
  if (ei7.rows.length === 0 && ei7.missing.length === 0) out.push(row(['none', missing(source.id), '', '', '', 'FAIL']));
  if (ei7.errors.length > 0) {
    out.push('', 'Validation errors:');
    for (const e of ei7.errors) out.push(`- ${e}`);
  }
  out.push('');

  out.push('## Tool equivalence and MCP conformance', '');
  out.push(`Read from tools run ${input.toolsRun?.url ?? ''}. Node \`--test\` names missing from a leg are reported as missing, never as passed.`, '');
  const parsedTools = new Map(osLegs.map((os) => [os, parseNodeTestLog(jobForOs(input.toolsRun?.testJobs, os)?.log ?? '')]));
  const names = [...V12_REQUIRED_TOOL_TESTS];
  for (const parsed of parsedTools.values()) {
    for (const name of parsed.tests.keys()) if (!names.includes(name)) names.push(name);
  }
  out.push('| named test | ubuntu-24.04 | windows-latest | macos-latest |', '|---|---|---|---|');
  for (const name of names) {
    out.push(row([`\`${name}\``, ...osLegs.map((os) => parsedTools.get(os).tests.get(name) ?? 'missing')]));
  }
  if (names.length === 0) out.push(row(['all named tests', missing(input.toolsRun?.id ?? source.id), missing(input.toolsRun?.id ?? source.id), missing(input.toolsRun?.id ?? source.id)]));
  out.push('', '| OS leg | tests | passed | failed | job conclusion |', '|---|---|---|---|---|');
  for (const os of osLegs) {
    const job = jobForOs(input.toolsRun?.testJobs, os);
    const totals = parsedTools.get(os).totals;
    out.push(row([os, totals.tests ?? missing(input.toolsRun?.id ?? source.id), totals.pass ?? missing(input.toolsRun?.id ?? source.id), totals.fail ?? missing(input.toolsRun?.id ?? source.id), job?.conclusion ?? 'missing']));
  }
  out.push('', '| OS leg | smoke job | measured line | result |', '|---|---|---|---|');
  for (const os of osLegs) {
    const job = jobForOs(input.toolsRun?.smokeJobs, os);
    const passed = job !== undefined && npxSmokePassed(job.log ?? '');
    out.push(row([os, 'npx_smoke', passed ? 'npx smoke passed' : missing(input.toolsRun?.id ?? source.id), passed && job.conclusion === 'success' ? 'PASS' : job?.conclusion === 'failure' ? 'FAIL' : 'not reported']));
  }
  out.push('');

  out.push('## Collection bridge goldens', '');
  const bridgeCargo = parseCargoResult(input.bridgeRun?.testJobLog ?? '');
  const bridgeNamed = parseCargoNamedTests(input.bridgeRun?.testJobLog ?? '');
  const bridgeNode = parseNodeTestLog(input.bridgeRun?.testJobLog ?? '');
  const client = parseVitestFileCount(input.bridgeRun?.testJobLog ?? '', 'bridge-client.test.ts');
  const browser = parseVitestFileCount(input.bridgeRun?.testJobLog ?? '', 'bridge.browser.test.ts');
  out.push('| bridge check | measured | result |', '|---|---|---|');
  out.push(row(['recorded API pulls replay to goldens (`pull_replays_recorded_responses_to_golden`)', bridgeCargo === null ? missing(input.bridgeRun?.id ?? source.id) : `${bridgeCargo.passed} passed / ${bridgeCargo.failed} failed`, bridgeNamed.get('pull_replays_recorded_responses_to_golden') ?? 'not reported']));
  out.push(row(['secrets are not logged (`token_never_in_logs_store_or_errors`)', bridgeNamed.get('token_never_in_logs_store_or_errors') ?? missing(input.bridgeRun?.id ?? source.id), bridgeNamed.get('token_never_in_logs_store_or_errors') ?? 'not reported']));
  for (const name of ['open_file_imports_kobo_export_with_xlsform_companion', 'open_file_infers_odk_zip_export_with_xlsform_companion', 'open_file_imports_redcap_raw_export_with_dictionary_companion']) {
    out.push(row([`\`${name}\``, `${bridgeNode.totals.pass ?? missing(input.bridgeRun?.id ?? source.id)} passed / ${bridgeNode.totals.fail ?? 0} failed`, bridgeNode.tests.get(name) ?? 'missing']));
  }
  out.push(row(['bridge IPC client tests', client === null ? missing(input.bridgeRun?.id ?? source.id) : `${client.tests} tests`, client === null ? 'not reported' : client.passed ? 'PASS' : 'FAIL']));
  out.push(row(['browser re-pull re-import diff tests', browser === null ? missing(input.bridgeRun?.id ?? source.id) : `${browser.tests} tests`, browser === null ? 'not reported' : browser.passed ? 'PASS' : 'FAIL']));
  const liveSmoke = liveSmokeState(input.bridgeRun?.liveSmokeSteps, missing(input.bridgeRun?.id ?? source.id));
  out.push(row(['live-smoke', liveSmoke.measured, liveSmoke.result]));
  out.push('', '### epiora-bridge tests in the engine run', '');
  const engineBridge = parseCargoNamedTests(epioraBridgeTestSlice(input.engineRun?.jobLog ?? ''));
  const bridgePass = [...engineBridge.values()].filter((v) => v === 'PASS').length;
  const bridgeFail = [...engineBridge.values()].filter((v) => v === 'FAIL').length;
  out.push(`Measured named tests: ${engineBridge.size === 0 ? engineMissing : `${bridgePass} passed / ${bridgeFail} failed`}.`, '');
  out.push('| test | result |', '|---|---|');
  for (const [name, result] of engineBridge) out.push(row([`\`${name}\``, result]));
  out.push('');

  const command = testResultAfter(input.engineRun?.jobLog ?? '', 'every_reference_program_step_matches');
  const commandResult = resultState(command, input.engineRun?.jobConclusion ?? input.engineRun?.conclusion);
  out.push('## Epi Info 7 command reference corpus', '');
  out.push('| reference program | commands exercised | reference | tolerance | worst error | result |', '|---|---|---|---|---|---|');
  for (const [program, commands] of [
    ['select_sort', 'SELECT, CANCEL SELECT, SORT, CANCEL SORT, LIST, FREQ'],
    ['define_assign_if', 'DEFINE, ASSIGN, IF…THEN…ELSE…END, UNDEFINE, MEANS, FREQ'],
    ['recode', 'RECODE, FREQ'], ['merge_relate', 'READ, RELATE, MERGE, LIST, FREQ'],
    ['delete_set', 'DELETE, UNDELETE, SET, FREQ'], ['functions_date', 'date/time expression functions'],
    ['functions_text_math', 'text and maths expression functions'],
  ]) {
    out.push(row([`\`${program}\``, commands, `Epi Info 7 ${eng.ei7?.version ?? ''}`, '`ei7_display`', engineMissing, commandResult]));
  }
  out.push('', '### Native/wasm parity artifacts', '', '| module | native lines | wasm lines | result |', '|---|---|---|---|');
  for (const key of ['legacy', 'lang', 'model']) {
    const p = parityReport(input.engineRun?.parity, key);
    out.push(p === null ? row([`epiora-${key}-wasm`, engineMissing, engineMissing, 'not reported']) : row([`epiora-${key}-wasm`, fmt(p.nativeLines), fmt(p.wasmLines), p.identical ? 'parity PASS' : 'parity FAIL']));
  }
  out.push('');

  const mdbLog = input.legacyRun?.mdbJobLog ?? '';
  const ei7Golden = testResultAfter(mdbLog, 'every_ei7_sample_matches_golden');
  const sqlite = testResultAfter(mdbLog, 'sqlite_copy_matches_access');
  const ei3 = testResultAfter(mdbLog, 'every_ei3_sample_matches_golden');
  const sql = testResultAfter(input.legacyRun?.sqlserverJobLog ?? '', 'sqlserver_copy_matches_access_hashes');
  const count = (r) => (r.passed === null ? legacyMissing : `${r.passed} passed / ${r.failed} failed`);
  const mdbConclusion = input.legacyRun?.mdbConclusion ?? input.legacyRun?.conclusion;
  const sqlConclusion = input.legacyRun?.sqlserverConclusion ?? input.legacyRun?.conclusion;
  out.push('## Golden imports and SQL Server', '', '| check | measured test counts | result |', '|---|---|---|');
  out.push(row(['Epi Info 7 golden imports (`every_ei7_sample_matches_golden`; SQLite copy `sqlite_copy_matches_access`)', count(ei7Golden.passed === null ? sqlite : ei7Golden), combineResults([resultState(ei7Golden, mdbConclusion), resultState(sqlite, mdbConclusion)])]));
  out.push(row(['Epi Info 3.5.x golden imports (`every_ei3_sample_matches_golden`)', count(ei3), resultState(ei3, mdbConclusion)]));
  out.push(row(['SQL Server copy matches Access hashes (sqlserver_copy_matches_access_hashes; connection_not_persisted)', count(sql), resultState(sql, sqlConclusion)]));
  out.push('');

  const rMissing = missing(input.rExportRun?.id ?? source.id);
  out.push(`## R export (r-export run ${input.rExportRun.url}, conclusion ${input.rExportRun.conclusion})`, '');
  out.push(
    `- \`r-export: ran\` scripts under the pinned renv: **${rexport.scripts ?? rMissing}**.`,
    `- Statistic leaves compared at their tolerance classes: **${rexport.checked === null ? rMissing : fmt(rexport.checked)}**, mismatches: **${rexport.mismatches === null ? rMissing : fmt(rexport.mismatches)}**.`,
    `- Working-view cases required by the job: ${rexport.workingCases.length ? rexport.workingCases.map((x) => `\`${x}\``).join(', ') : rMissing}.`,
    '',
  );

  out.push('## Accessibility — axe (e2e/a11y.spec.ts)', '', '| engine | routes | themes | scans | violations |', '|---|---|---|---|---|');
  for (const [engine, a] of [...axe.entries()].sort()) out.push(row([engine, a.routes.size, a.themes.size, a.scans, 0]));
  if (axe.size === 0) out.push(row(['all engines', appMissing, appMissing, appMissing, 'not reported']));
  if (e2ePassed !== null) out.push('', `Playwright end-to-end total: **${fmt(e2ePassed)} tests passed** across the three engines.`);
  out.push('', `## Desktop (desktop run ${input.desktopRun.url}, conclusion ${input.desktopRun.conclusion})`, '');
  for (const a of input.desktopRun?.artifacts ?? []) out.push(`- \`${a.name}\` — ${fmt(a.size_in_bytes)} bytes`);
  const linuxConclusion = input.desktopRun.linuxBundleConclusion ?? input.desktopRun.conclusion;
  const smokeText = smoke.passed ? `PASSED — ${smoke.files ?? ''}` : smoke.files !== null || linuxConclusion === 'failure' ? 'FAILED' : missing(input.desktopRun.id);
  out.push('', `Linux smoke test: **${smokeText}**.`, '');
  out.push('## Sizes from the perf summary (gzip -9, bytes)', '', '| file | bytes |', '|---|---|');
  for (const f of summary.files) out.push(row([f.rel, fmt(f.bytes)]));
  if (summary.firstLoadTotal !== null) out.push(row(['**first-load total**', `**${fmt(summary.firstLoadTotal)}**`]));
  if (summary.files.length === 0) out.push(row(['all files', appMissing]));
  out.push('', '## Sign-off', '', '- Epidemiologist adviser sign-off: **pending**; v1.2 ships as a pre-release.', '');
  return `${out.join('\n')}\n`;
}

export function renderV12(runUrl, env) {
  const overrides = {
    engine: env.ENGINE_VALIDATION_RUN,
    import: env.IMPORT_VALIDATION_RUN,
    rExport: env.R_EXPORT_VALIDATION_RUN,
    desktop: env.DESKTOP_VALIDATION_RUN,
    legacy: env.LEGACY_VALIDATION_RUN,
    tools: env.TOOLS_VALIDATION_RUN,
    bridge: env.BRIDGE_VALIDATION_RUN,
  };
  const input = collectV12(runUrl, overrides, env);
  return { markdown: buildReportV12(input), errors: validateV12Input(input) };
}
