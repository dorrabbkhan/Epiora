// Parsers for the v1.2 validation report. They read only CI artifacts,
// job logs and the already-merged Task 7 decision record; a value absent
// from those inputs stays absent so the renderer can report it as missing.

import { clean } from './validation-report-shared.mjs';

export const V12_REQUIRED_TOOL_TESTS = [
  'tool_result_equals_engine_bytes',
  'regression_corpus_json_equals_engine_bytes',
  'sdk_conformance_official_client',
  'no_network_calls',
  'r_script_present_where_contract_says',
  'outputs_validate_against_task10_schemas',
];

export const V12_EI7_CHOICES = [
  'A. Keep Epiora\'s explicit type-only classification and deterministic reference ordering',
  'A. Keep R-style pivot-drop and `aliased` cells',
  'A. Keep explicit `separation` undefined coefficient cells plus finite global diagnostics',
  'A. Keep R-converged coefficients plus Epiora\'s strict iteration/likelihood rule',
  'A. Keep the rank-aware Rao score test and estimable-rank df',
  'A. Keep Wald limits only for v1.2',
];

const splitRow = (line) =>
  line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim());
const uncode = (s) => s.replace(/`/g, '');

/** decisions.md `### v1.2 Task 7` accepted-comparison table → rows. */
export function parseTask7Table(decisionsMd) {
  const start = decisionsMd.indexOf('### v1.2 Task 7');
  if (start === -1) return [];
  const rest = decisionsMd.slice(start);
  const end = rest.indexOf('\n### ', 4);
  const section = end === -1 ? rest : rest.slice(0, end);
  const rows = [];
  let inTable = false;
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) {
      if (inTable) break;
      continue;
    }
    const cells = splitRow(line);
    if (cells[0] === 'case') {
      inTable = true;
      continue;
    }
    if (!inTable || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    if (cells.length < 5) continue;
    const key = /^((?:logistic|regress):L\d+)/.exec(cells[0])?.[1];
    if (key === undefined) continue;
    rows.push({
      case: key,
      statistic: uncode(cells[1]),
      term: uncode(cells[2]),
      engine: cells[3],
      ei7: cells[4],
    });
  }
  return rows;
}

const comparisonCase = (outputCase) =>
  outputCase.replace(/^ei7\/(logistic|regress)\/(L\d+)$/, '$1:$2');

/** Ignored-test stdout/stderr → mismatch rows plus the cargo harness line. */
export function parseEi7ComparisonLog(log) {
  const rows = [];
  let harness = null;
  for (const raw of log.split('\n')) {
    const line = clean(raw).trim();
    const row = /^case=(\S+) statistic=(\S+) term=(.*?) engine=(.*?) ei7=(\S+)\s*$/.exec(line);
    if (row !== null) {
      rows.push({
        outputCase: row[1],
        case: comparisonCase(row[1]),
        statistic: row[2],
        term: row[3],
        engine: row[4],
        ei7: row[5],
      });
      continue;
    }
    if (/^test result: /.test(line)) harness = line;
  }
  return { rows, harness };
}

const sameValue = (a, b) => String(a) === String(b);
const rowKey = (r) => `${r.case}|${r.statistic}|${r.term}`;
const rowLabel = (r) => `${r.case} ${r.statistic} ${r.term}`;

/**
 * Checks the measured EI7 mismatch rows against the owner-accepted Task 7
 * table. This is deliberately fail-closed: an extra row, a changed value,
 * a missing table row or missing harness output is an error.
 */
export function validateEi7Comparison(decisionsMd, log) {
  const expected = parseTask7Table(decisionsMd);
  const measured = parseEi7ComparisonLog(log);
  const errors = [];
  if (expected.length === 0) {
    errors.push('decisions.md has no ### v1.2 Task 7 accepted-comparison table');
  }
  if (measured.harness === null) {
    errors.push('EI7 comparison output has no harness result line');
  } else if (!/^test result: FAILED\./.test(measured.harness)) {
    errors.push('EI7 comparison harness did not report the designed FAILED result');
  }

  const byKey = new Map();
  const annotated = [];
  for (const row of measured.rows) {
    const key = rowKey(row);
    if (byKey.has(key)) errors.push(`${rowLabel(row)} is measured more than once`);
    byKey.set(key, row);
    const expectedRow = expected.find((r) => rowKey(r) === key);
    if (expectedRow === undefined) {
      errors.push(`${rowLabel(row)} is not in the Task 7 table`);
      annotated.push({ ...row, verdict: 'not in the Task 7 table' });
      continue;
    }
    const engineBad = !sameValue(row.engine, expectedRow.engine);
    const ei7Bad = !sameValue(row.ei7, expectedRow.ei7);
    if (engineBad) {
      errors.push(
        `changed engine value for ${rowLabel(row)}: measured ${row.engine}, table ${expectedRow.engine}`,
      );
    }
    if (ei7Bad) {
      errors.push(
        `changed EI7 value for ${rowLabel(row)}: measured ${row.ei7}, table ${expectedRow.ei7}`,
      );
    }
    annotated.push({ ...row, verdict: engineBad || ei7Bad ? 'FAIL' : 'match' });
  }

  const missing = [];
  for (const row of expected) {
    if (!byKey.has(rowKey(row))) {
      missing.push(row);
      errors.push(`Task 7 table row ${rowLabel(row)} is no longer measured`);
    }
  }
  return { errors, rows: annotated, missing, expectedCount: expected.length, harness: measured.harness };
}

/** Node `--test` stdout → per-test status plus the emitted totals. */
export function parseNodeTestLog(log) {
  const tests = new Map();
  const numberOf = (label) => {
    const matches = [...log.matchAll(new RegExp(`ℹ ${label} (\\d+)`, 'g'))];
    return matches.length === 0 ? null : Number(matches.at(-1)[1]);
  };
  for (const raw of log.split('\n')) {
    const line = clean(raw).trim();
    const m = /^([✔✖])\s+(.+?)(?:\s+\([\d.]+ms\))?\s*$/.exec(line);
    if (m === null) continue;
    const name = m[2];
    const prior = tests.get(name);
    tests.set(name, m[1] === '✖' || prior === 'FAIL' ? 'FAIL' : 'PASS');
  }
  return {
    tests,
    totals: { tests: numberOf('tests'), pass: numberOf('pass'), fail: numberOf('fail') },
  };
}

/** Rust test lines (`test name ... ok/FAILED`) in a log or log slice. */
export function parseCargoNamedTests(log) {
  const tests = new Map();
  for (const raw of log.split('\n')) {
    const line = clean(raw).trim();
    const m = /^test ([^\s]+) \.\.\. (ok|FAILED)\b/.exec(line);
    if (m !== null) tests.set(m[1], m[2] === 'ok' ? 'PASS' : 'FAIL');
  }
  return tests;
}

/** The cargo-test workspace slice belonging to the epiora-bridge crate. */
export function epioraBridgeTestSlice(log) {
  const lines = log.split('\n');
  const start = lines.findIndex((l) => clean(l).includes('epiora_bridge-'));
  if (start === -1) return '';
  let end = lines.findIndex((l, i) => i > start && clean(l).includes('epiora_bridge_wasm-'));
  if (end === -1) end = lines.findIndex((l, i) => i > start && clean(l).includes('epiora_core-'));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

/** First cargo `test result` summary in a log. */
export function parseCargoResult(log) {
  const line = log.split('\n').map(clean).find((l) => l.startsWith('test result: '));
  if (line === undefined) return null;
  const m = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed;/.exec(line);
  return m === null ? null : { verdict: m[1], passed: +m[2], failed: +m[3], line };
}

/** Vitest's compact file count for one test file. */
export function parseVitestFileCount(log, fileName) {
  for (const raw of log.split('\n')) {
    const line = clean(raw);
    if (!line.includes(fileName)) continue;
    const m = /\((\d+) tests\)/.exec(line);
    if (m !== null) return { tests: +m[1], passed: line.includes('✓'), line };
  }
  return null;
}

export const npxSmokePassed = (log) => clean(log).includes('npx smoke passed in');

/** live-smoke step metadata → a truthful not-run/run/failed state. */
export function liveSmokeState(steps, missingText) {
  const platformSteps = (steps ?? [])
    .filter((s) => ['Kobo live smoke', 'ODK live smoke', 'REDCap live smoke'].includes(s.name));
  if (platformSteps.length === 0) return { measured: missingText, result: 'not reported' };
  const skipped = platformSteps.filter((s) => s.conclusion === 'skipped').length;
  if (skipped === 3) {
    return { measured: 'all three platform steps skipped (no credentials configured)', result: 'not run' };
  }
  return {
    measured: platformSteps.map((s) => `${s.name}: ${s.conclusion}`).join('; '),
    result: platformSteps.some((s) => s.conclusion === 'failure') ? 'FAIL' : 'PASS',
  };
}

/** `epiora-*-wasm: <bytes>` / `mdb: <bytes>` lines in the engine job log. */
export function parseLazySizes(log) {
  const sizes = new Map();
  for (const raw of log.split('\n')) {
    const line = clean(raw);
    const m = /^(epiora-(?:legacy|lang|bridge|model)-wasm|mdb): (\d+|not built)\s*$/.exec(line);
    if (m !== null) sizes.set(m[1], m[2] === 'not built' ? null : Number(m[2]));
  }
  return sizes;
}
