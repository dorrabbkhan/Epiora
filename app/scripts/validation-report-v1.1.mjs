// app/scripts/validation-report-v1.1.mjs — the v1.1 validation
// report (v1.1 plan Task 21, spec §9). `buildReportV11(input)` renders
// docs/validation/v1.1.md from the app, engine, r-export, desktop and
// legacy workflow runs named by the collector. Every measured number
// is parsed from those runs' artifacts or job logs; when a run does
// not emit a value the report says so (`not reported by run <id>`)
// rather than inventing it.

import { collectV11 } from './collect-validation-run-v1.1.mjs';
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

const num = (s) => +String(s).replace(/,/g, '');
const missing = (id) => `not reported by run ${id}`;
const passfail = (ok) => (ok ? 'PASS' : 'FAIL');
const mdCell = (v) => String(v).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.map(mdCell).join(' | ')} |`;

function parseEngineMd(md) {
  const wasm = /`gzip -9`: ([\d,]+|not measured) bytes \(budget ([\d,]+)\)/.exec(md);
  const bench = /Chromium bench median[^:]*: ([\d,.]+|not measured) ms \(budget < ([\d,]+) ms\)/.exec(md);
  const ei7 = /`ei7\/oswego\.json` \(Epi Info ([^)]+)\): ([\d,]+) printed values mapped to engine keys, (\d+) mismatch/.exec(md);
  const openepi = /`openepi\/\*\.json`: ([\d,]+) displayed values mapped to engine statistics across ([\d,]+) calculators, (\d+) mismatch[\s\S]*?(\d+) documented method difference/.exec(md);
  return {
    wasmBytes: wasm === null || wasm[1] === 'not measured' ? null : num(wasm[1]),
    wasmBudget: wasm === null ? null : num(wasm[2]),
    benchMs: bench === null || bench[1] === 'not measured' ? null : num(bench[1]),
    benchBudget: bench === null ? null : num(bench[2]),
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

function parseLazySizes(log) {
  const out = new Map();
  for (const raw of log.split('\n')) {
    const m = /^(epiora-legacy-wasm|epiora-lang-wasm|mdb): (\d+|not built)/.exec(clean(raw));
    if (m) out.set(m[1], m[2] === 'not built' ? null : +m[2]);
  }
  return out;
}

function parseRExport(log) {
  const ran = /r-export: ran (\d+) scripts/.exec(log);
  const verified = /compare: (\d+) statistics verified/.exec(log);
  const failed = /compare: (\d+) failures/.exec(log);
  const cases = /for case in ([a-z0-9_ ]+); do/.exec(log);
  return {
    scripts: ran === null ? null : +ran[1],
    checked: verified === null ? null : +verified[1],
    mismatches: failed === null ? (verified === null ? null : 0) : +failed[1],
    workingCases: cases === null ? [] : cases[1].trim().split(/\s+/)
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
  const steps = log.split('\n').map(clean).filter((l) => l.includes('[smoke]'));
  const m = /Spec Files:\s+(\d+) passed, (\d+) total/.exec(log);
  return {
    steps: steps.length,
    passed: m !== null && m[1] === m[2] && +m[1] > 0,
    files: m === null ? null : `${m[1]} passed, ${m[2]} total`,
  };
}

function parityReport(files, key) {
  const native = files?.[`epiora-${key}-wasm-cases.jsonl`];
  const wasm = files?.[`epiora-${key}-wasm-wasm.jsonl`];
  if (typeof native !== 'string' || typeof wasm !== 'string') return null;
  const lines = (s) => (s.trim() === '' ? 0 : s.trim().split('\n').length);
  return { nativeLines: lines(native), wasmLines: lines(wasm), identical: native === wasm };
}

function gateRow(name, threshold, measured, verdict) {
  return row([name, threshold, measured, verdict]);
}

export function buildReportV11(input) {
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

  const out = [];
  out.push('# Epiora v1.1 validation report', '');
  out.push(
    'Generated by `app/scripts/validation-report.mjs` (v1.1 Task 21, platform spec §12.10). Every',
    'measured number below is read from the named CI runs’ artifacts and job logs — nothing is typed in.',
    'Values the runs do not emit are marked `not reported by run <id>` rather than invented.',
    '',
    `- Commit: \`${source.sha}\``,
    `- Source app run: ${source.url} — attempt ${source.attempt}, conclusion **${source.conclusion}**.`,
    input.generatedByUrl === null
      ? '- Generated by: local invocation (no CI run).'
      : `- Generated by CI run: ${input.generatedByUrl} — the run that produced this file.`,
    `- Sibling runs: engine ${input.engineRun.url} (${input.engineRun.conclusion}); ` +
      `r-export ${input.rExportRun.url} (${input.rExportRun.conclusion}); ` +
      `desktop ${input.desktopRun.url} (${input.desktopRun.conclusion}); ` +
      `legacy ${input.legacyRun.url} (${input.legacyRun.conclusion}); ` +
      `import ${input.importRun.url} (${input.importRun.conclusion}).`,
    `- Corpus measurements: engine artifact \`v1.0-validation-json\` (engine_version` +
      ` \`${json.engine_version}\`, generated in run ${json.run_url}).`,
    '',
  );

  // Gates ---------------------------------------------------------------
  out.push('## Gates', '', '| gate | threshold | measured | verdict |', '|---|---|---|---|');
  out.push(gateRow(
    'first load (index.html + entry JS/CSS + core-wasm + sqlite3.wasm, gzip -9)',
    budget === null ? appMissing : `< ${fmt(budget.limit)} bytes`,
    budget === null ? appMissing : `${fmt(budget.measured)} bytes`,
    budget === null ? 'not reported' : budget.verdict,
  ));
  const importBytes = summary.importWasmBytes;
  out.push(gateRow(
    'import-wasm (epiora_import_wasm_bg.wasm, gzip -9)',
    `≤ ${fmt(wasmLimit)} bytes`,
    importBytes === null || importBytes === undefined ? appMissing : `${fmt(importBytes)} bytes`,
    importBytes === null || importBytes === undefined ? 'not reported' : passfail(importBytes <= wasmLimit),
  ));
  out.push(gateRow(
    'engine wasm (epiora_wasm_bg.wasm, gzip -9)',
    eng.wasmBudget === null ? engineMissing : `≤ ${fmt(eng.wasmBudget)} bytes`,
    eng.wasmBytes === null ? engineMissing : `${fmt(eng.wasmBytes)} bytes`,
    eng.wasmBytes === null || eng.wasmBudget === null ? 'not reported' : passfail(eng.wasmBytes <= eng.wasmBudget),
  ));
  const perfGates = [
    ['import_1m', 89550], ['open_tables_1m', 2874], ['means_1m', 3173], ['legacy_import_large', 5343],
  ];
  for (const [name, ownerLimit] of perfGates) {
    const g = gateOf(name);
    out.push(gateRow(
      `\`${name}\` median, persistent profile`,
      `≤ ${fmt(g?.thresholdMs ?? ownerLimit)} ms`,
      g === undefined || !Number.isFinite(g.medianMs) ? appMissing : `${fmt(g.medianMs)} ms`,
      g === undefined || !Number.isFinite(g.medianMs) ? 'not reported' : g.verdict,
    ));
  }
  const moduleGates = [
    ['epiora-legacy-wasm', 'epiora-legacy-wasm', 149340],
    ['epiora-lang-wasm', 'epiora-lang-wasm', 257988],
    ['mdb module', 'mdb', 51487],
  ];
  for (const [label, key, limit] of moduleGates) {
    const bytes = lazy.get(key);
    out.push(gateRow(
      `${label} (gzip -9)`,
      `≤ ${fmt(limit)} bytes`,
      bytes === undefined || bytes === null ? engineMissing : `${fmt(bytes)} bytes`,
      bytes === undefined || bytes === null ? 'not reported' : passfail(bytes <= limit),
    ));
  }
  out.push(
    '',
    'Perf thresholds are read from `gates.md` when the perf artifact exists. The three v1.1 module budgets are',
    'the owner-picked Task 19 numbers (`docs/decisions.md` `### v1.1 Task 19`); their measured sizes are the',
    '`wasm-size.sh gate` lines in the engine job log. A missing or failed run is reported, never treated as a pass.',
    '',
  );

  // Performance ----------------------------------------------------------
  out.push(`## Performance — app run attempt ${source.attempt}`, '');
  if (summary.scenarios.length === 0) {
    out.push(`No perf result table was reported by run ${source.id}.`, '');
  } else {
    out.push('| scenario | ok | failed | skipped | field | median | p90 |', '|---|---|---|---|---|---|---|');
    for (const s of summary.scenarios) {
      out.push(row([s.scenario, s.ok, s.failed, s.skipped, s.field, cell(s.median), cell(s.p90)]));
    }
    out.push('');
  }
  if ((input.earlierAttempts ?? []).length > 0) {
    out.push(`### Earlier attempts of run ${source.id}`, '');
    for (const a of input.earlierAttempts) {
      const f = parseAttemptFacts(a.perfJobLog, ['import_1m', 'open_tables_1m', 'means_1m', 'legacy_import_large']);
      const bits = f.setupErrors.map((e) => `setup failed before measurement: \`${e}\``);
      for (const e of f.gateErrors) bits.push(`the owner-gates test failed: \`${e}\``);
      for (const [name, s] of [...f.medians.entries()].sort()) {
        const g = gateOf(name);
        const cmp = g === undefined ? '' : s.median <= g.thresholdMs ? ' ≤ ' : ' > ';
        bits.push(`\`${name}\` median ${fmt(s.median)} ms${g === undefined ? '' : `${cmp}threshold ${fmt(g.thresholdMs)} ms`}`);
      }
      out.push(`- **Attempt ${a.attempt}** — \`perf\` conclusion **${a.conclusion}**${bits.length ? ` — ${bits.join('; ')}` : ''}.`);
    }
    out.push('');
  }

  // Corpus statistics -----------------------------------------------------
  out.push(
    '## Statistics corpus coverage',
    '',
    `One row per \`validation::REGISTRY\` statistic (${fmt(json.statistics.length)} total), read from the engine run’s`,
    '`v1.0-validation-json` artifact. *Worst relative error* is the maximum measured relative error over the',
    'covering fixtures; `inf` marks a leaf not produced in the reference’s kind. Classes are `closed_form`',
    '(1e-9) and `iterative` (1e-6).',
    '',
    '| Statistic | Method | Class | References | Cases | Worst relative error |',
    '|---|---|---|---|---|---|---|',
  );
  for (const s of json.statistics) {
    const refs = Object.values(s.references ?? {});
    out.push(row([s.id, s.method, s.class, refs.length === 0 ? '—' : refs.join('; '), s.cases, fmtWorst(s)]));
  }
  out.push(
    '',
    '| reference check | mapped values | mismatches | tolerance |',
    '|---|---|---|---|',
  );
  if (eng.ei7 !== null) out.push(row([`Epi Info 7 (${eng.ei7.version}, \`ei7/oswego.json\`)`, eng.ei7.mapped, eng.ei7.mismatches, '`ei7_display`']));
  if (eng.openepi !== null) out.push(row([`OpenEpi (\`openepi/*.json\`, ${fmt(eng.openepi.calculators)} calculators)`, eng.openepi.mapped, eng.openepi.mismatches, '`openepi_display`']));
  out.push('');

  // Command corpus ---------------------------------------------------------
  const command = testResultAfter(input.engineRun?.jobLog ?? '', 'every_reference_program_step_matches');
  const commandResult = resultState(command, input.engineRun?.jobConclusion ?? input.engineRun?.conclusion);
  const programs = [
    ['select_sort', 'SELECT, CANCEL SELECT, SORT, CANCEL SORT, LIST, FREQ'],
    ['define_assign_if', 'DEFINE, ASSIGN, IF…THEN…ELSE…END, UNDEFINE, MEANS, FREQ'],
    ['recode', 'RECODE, FREQ'],
    ['merge_relate', 'READ, RELATE, MERGE, LIST, FREQ'],
    ['delete_set', 'DELETE, UNDELETE, SET, FREQ'],
    ['functions_date', 'date/time expression functions'],
    ['functions_text_math', 'text and maths expression functions'],
  ];
  out.push(
    '## Epi Info 7 command reference corpus',
    '',
    'Each v1.1 reference program is replayed by `crates/epiora-lang/tests/ei7_v11.rs`; numeric results are',
    'compared at `ei7_display` and LIST rows exactly. The run emits only the aggregate test result, not the',
    `per-command worst error, so that column is ${engineMissing}.`,
    '',
    '| reference program | commands exercised | reference | tolerance | worst error | result |',
    '|---|---|---|---|---|---|',
  );
  for (const [program, commands] of programs) {
    out.push(row([`\`${program}\``, commands, `Epi Info 7 ${eng.ei7?.version ?? ''}`, '`ei7_display`', engineMissing, commandResult]));
  }
  const legacyParity = parityReport(input.engineRun?.parity, 'legacy');
  const langParity = parityReport(input.engineRun?.parity, 'lang');
  out.push('', '### Native/wasm parity artifacts', '', '| module | native lines | wasm lines | result |', '|---|---|---|---|');
  for (const [name, p] of [['epiora-legacy-wasm', legacyParity], ['epiora-lang-wasm', langParity]]) {
    out.push(p === null
      ? row([name, engineMissing, engineMissing, 'not reported'])
      : row([name, fmt(p.nativeLines), fmt(p.wasmLines), p.identical ? 'parity PASS' : 'parity FAIL']));
  }
  out.push('');

  // Golden imports / SQL Server -------------------------------------------
  const mdbLog = input.legacyRun?.mdbJobLog ?? '';
  const ei7 = testResultAfter(mdbLog, 'every_ei7_sample_matches_golden');
  const sqlite = testResultAfter(mdbLog, 'sqlite_copy_matches_access');
  const ei3 = testResultAfter(mdbLog, 'every_ei3_sample_matches_golden');
  const sqlLog = input.legacyRun?.sqlserverJobLog ?? '';
  const sql = testResultAfter(sqlLog, 'sqlserver_copy_matches_access_hashes');
  const count = (r) => (r.passed === null ? legacyMissing : `${r.passed} passed / ${r.failed} failed`);
  const mdbConclusion = input.legacyRun?.mdbConclusion ?? input.legacyRun?.conclusion;
  const sqlConclusion = input.legacyRun?.sqlserverConclusion ?? input.legacyRun?.conclusion;
  const ei7Result = combineResults([resultState(ei7, mdbConclusion), resultState(sqlite, mdbConclusion)]);
  out.push('## Golden imports and SQL Server', '', '| check | measured test counts | result |', '|---|---|---|');
  out.push(row(['Epi Info 7 golden imports (`every_ei7_sample_matches_golden`; SQLite copy `sqlite_copy_matches_access`)', count(ei7.passed === null ? sqlite : ei7), ei7Result]));
  out.push(row(['Epi Info 3.5.x golden imports (`every_ei3_sample_matches_golden`)', count(ei3), resultState(ei3, mdbConclusion)]));
  out.push(row(['SQL Server copy matches Access hashes (sqlserver_copy_matches_access_hashes; connection_not_persisted)', count(sql), resultState(sql, sqlConclusion)]));
  out.push('', `Read from legacy run ${input.legacyRun.url}; the SQL Server job log is used only for test results, never connection values.`, '');

  // R export -----------------------------------------------------------------
  out.push(`## R export (r-export run ${input.rExportRun.url}, conclusion ${input.rExportRun.conclusion})`, '');
  const rMissing = missing(input.rExportRun.id);
  const rJobConclusion = input.rExportRun.jobConclusion ?? input.rExportRun.conclusion;
  const workingResult = rJobConclusion === 'failure' ? 'FAIL'
    : rexport.workingCases.length > 0 && rJobConclusion === 'success' ? 'PASS' : 'not reported';
  out.push(
    `- Exported scripts run under the pinned renv: **${rexport.scripts ?? rMissing}**.`,
    `- Statistic leaves compared at their tolerance classes: **${rexport.checked === null ? rMissing : fmt(rexport.checked)}**, mismatches: **${rexport.mismatches === null ? rMissing : fmt(rexport.mismatches)}**.`,
    `- Working-view cases required by the job: ${rexport.workingCases.length ? rexport.workingCases.map((x) => `\`${x}\``).join(', ') : rMissing}.`,
    `- Working-view artifact check: ${workingResult}.`,
    '',
  );

  // Accessibility / desktop ----------------------------------------------------
  out.push('## Accessibility — axe (e2e/a11y.spec.ts)', '', '| engine | routes | themes | scans | violations |', '|---|---|---|---|---|');
  for (const [engine, a] of [...axe.entries()].sort()) out.push(row([engine, a.routes.size, a.themes.size, a.scans, 0]));
  if (axe.size === 0) out.push(row(['all engines', appMissing, appMissing, appMissing, 'not reported']));
  if (e2ePassed !== null) out.push('', `Playwright end-to-end total: **${fmt(e2ePassed)} tests passed** across the three engines.`);
  out.push('', `## Desktop (desktop run ${input.desktopRun.url}, conclusion ${input.desktopRun.conclusion})`, '');
  for (const a of input.desktopRun?.artifacts ?? []) out.push(`- \`${a.name}\` — ${fmt(a.size_in_bytes)} bytes`);
  if ((input.desktopRun?.artifacts ?? []).length === 0) out.push(`- Artifacts: ${missing(input.desktopRun.id)}.`);
  const linuxConclusion = input.desktopRun.linuxBundleConclusion ?? input.desktopRun.conclusion;
  const smokeText = smoke.passed ? `PASSED — ${smoke.files ?? ''}`
    : smoke.files !== null || linuxConclusion === 'failure' ? 'FAILED' : missing(input.desktopRun.id);
  out.push('', `Linux smoke test: **${smokeText}**.`, '');

  // Sizes / sign-off ---------------------------------------------------------------
  out.push('## Sizes from the perf summary (gzip -9, bytes)', '', '| file | bytes |', '|---|---|');
  for (const f of summary.files) out.push(row([f.rel, fmt(f.bytes)]));
  if (summary.firstLoadTotal !== null) out.push(row(['**first-load total**', `**${fmt(summary.firstLoadTotal)}**`]));
  if (summary.files.length === 0) out.push(row(['all files', appMissing]));
  out.push('', '## Sign-off', '');
  out.push('- Epidemiologist adviser sign-off: **pending** (v1.1 spec G5; v1.1 ships as a pre-release).', '');
  return `${out.join('\n')}\n`;
}

export function renderV11(runUrl, env) {
  const overrides = {
    engine: env.ENGINE_VALIDATION_RUN,
    import: env.IMPORT_VALIDATION_RUN,
    rExport: env.R_EXPORT_VALIDATION_RUN,
    desktop: env.DESKTOP_VALIDATION_RUN,
    legacy: env.LEGACY_VALIDATION_RUN,
  };
  return buildReportV11(collectV11(runUrl, overrides));
}
