// app/scripts/validation-report-shared.mjs — parsing and formatting
// helpers shared by the versioned validation-report renderers. Every
// parser reads CI artifacts or job logs; no renderer invents a missing
// measurement.

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const stripTs = (s) =>
  s.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s+/, '');
const clean = (line) => stripTs(stripAnsi(line));
const fmt = (x) =>
  Number(x).toLocaleString('en-US', { maximumFractionDigits: 1 });
const cell = (v) => (/^-?[\d.]+$/.test(String(v)) ? fmt(v) : String(v));



/** gates.md table → [{scenario, ok, failed, skipped, medianMs, thresholdMs, verdict}] */
function parseGates(md) {
  const rows = [];
  for (const line of md.split('\n')) {
    if (!line.startsWith('|') || line.includes('scenario') || line.startsWith('|---')) continue;
    const c = line.split('|').map((x) => x.trim()).filter(Boolean);
    if (c.length === 7) {
      rows.push({
        scenario: c[0], ok: +c[1], failed: +c[2], skipped: +c[3],
        medianMs: +c[4], thresholdMs: +c[5], verdict: c[6],
      });
    }
  }
  return rows;
}

/** summary.md → {profiles, scenarios, failures, files, firstLoadTotal, importWasmBytes} */
function parseSummary(md) {
  const lines = md.split('\n');
  const profiles = /profile\(s\): (.+)/.exec(md)?.[1].split(',').map((s) => s.trim()) ?? [];
  const scenarios = [];
  const failures = [];
  const files = [];
  let section = null;
  let firstLoadTotal = null;
  let importWasmBytes = null;
  for (const line of lines) {
    if (line.startsWith('### ')) { section = line.slice(4).trim(); continue; }
    if (line.startsWith('| scenario ')) { section = 'scenarios'; continue; }
    if (line.startsWith('| file ')) { section = 'sizes'; continue; }
    if (line.startsWith('|---')) continue;
    if (line.startsWith('|')) {
      const c = line.split('|').map((x) => x.trim()).filter(Boolean);
      if (section === 'scenarios' && c.length === 7) {
        scenarios.push({ scenario: c[0], ok: +c[1], failed: +c[2], skipped: +c[3], field: c[4], median: c[5], p90: c[6] });
      } else if (section === 'sizes') {
        if (c[0].includes('first-load total')) {
          const num = c.find((x) => /^\d+$/.test(x.replace(/\*/g, '')));
          firstLoadTotal = num === undefined ? null : +num.replace(/\*/g, '');
        } else if (c.length === 5) {
          files.push({ role: c[0], rel: c[1].replace(/`/g, ''), bytes: +c[2] });
        } else if (c.length === 2) {
          files.push({ role: c[0], rel: c[0], bytes: +c[1] });
        }
      }
      continue;
    }
    if (section === 'Failures') {
      const m = /^- run (\d+) · ([^·]+) · ([^·]+)/.exec(line);
      if (m) failures.push({ run: +m[1], scenario: m[2].trim(), error: m[3].trim() });
    }
    const w = /import-wasm gzip -9: \*\*(\d+) bytes\*\*/.exec(line);
    if (w) importWasmBytes = +w[1];
  }
  return { profiles, scenarios, failures, files, firstLoadTotal, importWasmBytes };
}

/** app job log → Map engine → {routes, themes, scans} */
function parseAxe(log) {
  const per = new Map();
  for (const raw of log.split('\n')) {
    const m = /\[(\w+)\] › e2e\/a11y\.spec\.ts:\d+:\d+ › (.+?) in (\w+) has no axe violations/.exec(clean(raw));
    if (!m) continue;
    const e = per.get(m[1]) ?? { routes: new Set(), themes: new Set(), scans: 0 };
    e.routes.add(m[2]);
    e.themes.add(m[3]);
    e.scans += 1;
    per.set(m[1], e);
  }
  return per;
}

/** Conformance counts + e2e total from the app and native-store logs. */
function parseConformance(appLog, nativeLog) {
  const opfs = new Map();
  let native = null;
  let e2ePassed = null;
  for (const raw of appLog.split('\n')) {
    const l = clean(raw);
    let m = /store-opfs \((\w+)\)\s+src\/store\/conformance\/opfs\.browser\.test\.ts \((\d+) tests\)/.exec(l);
    if (m) opfs.set(m[1], { tests: +m[2], passed: l.includes('✓') });
    m = /^(\d+) passed \(/.exec(l.trim());
    if (m) e2ePassed = +m[1];
  }
  for (const raw of nativeLog.split('\n')) {
    const l = clean(raw);
    const t = /native\.test\.ts \((\d+) tests\)/.exec(l);
    const p = /Tests (\d+) passed/.exec(l);
    if (t) native = { tests: +t[1] };
    if (p && native !== null) native.passed = +p[1];
  }
  return { opfs, native, e2ePassed };
}

const parseBudget = (log) => {
  const m = /first-load budget: (\d+) bytes vs (\d+) limit → (\w+)/.exec(log);
  return m === null ? null : { measured: +m[1], limit: +m[2], verdict: m[3] };
};

const parseWasmLimit = (log) =>
  +(/wasm-size\.sh "?\$f"? (\d+)/.exec(log)?.[1] ?? 0);

/** A `perf` job log → {failedTests, timeouts, gateErrors, setupErrors, medians}. */
function parseAttemptFacts(log, scenarios = ['import_1m', 'open_tables_1m']) {
  const failedTests = [];
  const timeouts = [];
  const gateErrors = [];
  const setupErrors = [];
  const medians = new Map();
  for (const raw of log.split('\n')) {
    const l = clean(raw);
    let m = /✘\s+\d+ \[chromium\] › perf\/perf\.spec\.ts:\d+:\d+ › (.+?) \(([\d.]+[ms]+)\)/.exec(l);
    if (m) failedTests.push({ name: m[1].trim(), elapsed: m[2] });
    m = /Test timeout of (\d+)ms exceeded/.exec(l);
    if (m) timeouts.push(+m[1]);
    m = /Error: ([a-z0-9_]+: .+)$/.exec(l);
    if (m && scenarios.some((name) => m[1].startsWith(`${name}:`))) gateErrors.push(m[1].trim());
    if (/curl: \(\d+\)/.test(l)) setupErrors.push(l.trim());
    m = /^\| ([a-z0-9_]+) \| (\d+) \| (\d+) \| (\d+) \| ms \| ([\d.]+) \| ([\d.]+) \|/.exec(l);
    if (m && scenarios.includes(m[1])) medians.set(m[1], { ok: +m[2], failed: +m[3], skipped: +m[4], median: +m[5], p90: +m[6] });
  }
  return { failedTests, timeouts, gateErrors, setupErrors, medians };
}

const parseSmoke = (log) => {
  const steps = log.split('\n').map(clean).filter((l) => l.includes('[smoke]'));
  const m = /Spec Files:\s+(\d+) passed, (\d+) total/.exec(log);
  return {
    steps: steps.length,
    passed: m !== null && m[1] === m[2] && +m[1] > 0,
    files: m === null ? null : `${m[1]} passed, ${m[2]} total`,
  };
};

export {
  cell,
  clean,
  fmt,
  parseAttemptFacts,
  parseAxe,
  parseBudget,
  parseConformance,
  parseGates,
  parseSmoke,
  parseSummary,
  parseWasmLimit,
};
