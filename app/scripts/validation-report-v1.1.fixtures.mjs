// Sample inputs for the v1.1 validation-report tests (v1.1 plan
// Task 21): artifacts and job-log fragments shaped like the runs at
// 8dbb193. `buildV11Input` assembles the pure renderer input without
// network access.

export const V11_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46687790438';
export const V11_ENGINE_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46687790714';
export const V11_R_EXPORT_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46687790564';
export const V11_DESKTOP_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46687790498';
export const V11_LEGACY_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46688044438';
export const V11_IMPORT_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/46687790683';
export const V11_SHA = '8dbb193facf2dc7d0d3e24f2bc5ab05f942f3d71';

export const V11_GATES_MD = [
  '### Perf gates — owner thresholds',
  '',
  '| scenario | ok | failed | skipped | median ms | threshold ms | verdict |',
  '|---|---|---|---|---|---|---|',
  '| import_1m | 5 | 0 | 0 | 71621.8 | 89550 | PASS |',
  '| open_tables_1m | 5 | 0 | 0 | 2263.3 | 2874 | PASS |',
  '| means_1m | 5 | 0 | 0 | 2102.4 | 3173 | PASS |',
  '| legacy_import_large | 5 | 0 | 0 | 2603.3 | 5343 | PASS |',
  '',
].join('\n');

export const V11_GATES_FAIL_MD = V11_GATES_MD.replace(
  '| legacy_import_large | 5 | 0 | 0 | 2603.3 | 5343 | PASS |',
  '| legacy_import_large | 5 | 0 | 0 | 3311.6 | 3255 | FAIL |',
);

export const V11_ATTEMPT1_PERF_LOG = [
  '2026-12-01T16:12:21.2705297Z curl: (22) The requested URL returned error: 618',
  '2026-12-01T16:13:22.3074419Z Error: Timed out waiting 60000ms from config.webServer.',
].join('\n');

export const V11_ATTEMPT2_PERF_LOG = [
  '2026-12-01T17:08:54.4210120Z     Error: legacy_import_large: median 3311.600000000035 ms > 3255 ms',
  '2026-12-01T17:13:44.3831275Z | legacy_import_large | 5 | 0 | 0 | ms | 3311.6 | 3415.4 |',
  '2026-12-01T17:13:44.3834088Z | open_tables_1m | 5 | 0 | 0 | ms | 2408.9 | 2531.5 |',
].join('\n');

export const V11_SUMMARY_MD = [
  'profile(s): persistent',
  '',
  '| scenario | ok | failed | skipped | field | median | p90 |',
  '|---|---|---|---|---|---|---|',
  '| import_1m | 5 | 0 | 0 | ms | 71621.8 | 71937.9 |',
  '| open_tables_1m | 5 | 0 | 0 | ms | 2263.3 | 2276.1 |',
  '| means_1m | 5 | 0 | 0 | ms | 2102.4 | 2190.2 |',
  '| legacy_import_large | 5 | 0 | 0 | ms | 2603.3 | 2701.8 |',
  '| import_1m_cpu4 | 3 | 0 | 0 | ms | 79425.5 | 79965.7 |',
  '| legacy_import_large_cpu4 | 3 | 0 | 0 | ms | 5100.4 | 5300.8 |',
  '',
  '### Sizes (gzip -9, bytes)',
  '| file | dist-nohooks | bytes | dist | bytes |',
  '|---|---|---|---|---|',
  '| index.html | `index.html` | 340 | `index.html` | 344 |',
  '| entry JS | `assets/index.js` | 232477 | `assets/index.js` | 232436 |',
  '| entry CSS | `assets/index.css` | 2907 | `assets/index.css` | 2907 |',
  '| core .wasm | `assets/epiora_wasm_bg.wasm` | 138370 | `assets/epiora_wasm_bg.wasm` | 138370 |',
  '| sqlite3.wasm | `assets/sqlite3.wasm` | 407291 | `assets/sqlite3.wasm` | 407291 |',
  '| **first-load total** | | **781385** | | **781348** |',
  '',
  'import-wasm gzip -9: **521469 bytes** (`crates/epiora-import-wasm/pkg/epiora_import_wasm_bg.wasm`)',
  '',
].join('\n');

const axeLines = ['chromium', 'firefox', 'webkit'].flatMap((engine) =>
  ['/p/demo/analysis', '/p/demo/register'].flatMap((route) =>
    ['light', 'dark'].map(
      (theme) =>
        `2026-12-01T16:00:00.0Z   ✓    1 [${engine}] › e2e/a11y.spec.ts:8:5 › ` +
        `${route} in ${theme} has no axe violations (1.0s)`,
    ),
  ),
);

export const V11_APP_JOB_LOG = [
  '2026-12-01T16:00:00.0Z first-load budget: 781385 bytes vs 5000000 limit → PASS (fails at or above the limit)',
  '2026-12-01T16:20:00.0Z   171 passed (4.2m)',
  ...axeLines,
].join('\n');

export const V11_ENGINE_MD = [
  '# Epiora v0.2 validation report',
  '',
  `- Commit: \`${V11_SHA}\``,
  `- CI run: ${V11_ENGINE_URL}`,
  '- Optimised engine `.wasm` after `gzip -9`: 145,123 bytes (budget 409,600)',
  '- Chromium bench median (1,000,000 rows, `datasetFromColumns` + stratified `tables`): 512.3 ms (budget < 1,000 ms)',
  '',
  '## Epi Info 7 check',
  '',
  '`ei7/oswego.json` (Epi Info 7.2.7.0): 148 printed values mapped to engine keys, 0 mismatch(es) at `ei7_display` (half a unit in the last displayed decimal, spec §6.4). Every printed label maps to an engine key.',
  '',
  '## OpenEpi check',
  '',
  '`openepi/*.json`: 210 displayed values mapped to engine statistics across 18 calculators, 0 mismatch(es) at `openepi_display` (half a unit in the last displayed decimal, spec §9), 3 documented method difference(s).',
  '',
].join('\n');

export const V11_ENGINE_JSON = {
  engine_version: '1.0.0',
  commit: V11_SHA,
  run_url: V11_ENGINE_URL,
  statistics: [
    {
      id: 'two_by_two.odds_ratio.mle',
      method: 'fixtures/R/tables.R',
      class: 'closed_form',
      references: { r: 'R 4.6.2: epitools 0.5-10.1', ei7: 'Epi Info 7' },
      cases: 40,
      worst_error: 1.2e-10,
    },
    {
      id: 'means.anova.f',
      method: 'fixtures/R/means.R',
      class: 'iterative',
      references: { r: 'R 4.6.2: stats 4.6.2' },
      cases: 8,
      worst_error: 3.4e-8,
    },
  ],
};

export const V11_ENGINE_JOB_LOG = [
  '2026-12-01T16:00:00.0Z      Running tests/ei7_v11.rs (target/debug/deps/ei7_v11-test)',
  '2026-12-01T16:00:01.0Z test every_reference_program_step_matches ... ok',
  '2026-12-01T16:00:02.0Z parity: 19 golden projects bit-identical',
  '2026-12-01T16:00:03.0Z parity: 7 cases bit-identical (7 stamped replays)',
  '2026-12-01T16:00:04.0Z epiora-legacy-wasm: 135739',
  '2026-12-01T16:00:05.0Z epiora-lang-wasm: 234523',
  '2026-12-01T16:00:06.0Z mdb: 46806',
].join('\n');

export const V11_ENGINE_PARITY = {
  'epiora-legacy-wasm-cases.jsonl': '{"input":"a"}\n{"input":"b"}\n',
  'epiora-legacy-wasm-wasm.jsonl': '{"input":"a"}\n{"input":"b"}\n',
  'epiora-lang-wasm-cases.jsonl': '{"input":"c"}\n',
  'epiora-lang-wasm-wasm.jsonl': '{"input":"c"}\n',
};

export const V11_LEGACY_MDB_LOG = [
  '2026-12-01T16:00:00.0Z      Running tests/ei3.rs (target/debug/deps/ei3-test)',
  '2026-12-01T16:00:01.0Z test every_ei3_sample_matches_golden ... ok',
  '2026-12-01T16:00:02.0Z test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.79s',
  '2026-12-01T16:00:03.0Z      Running tests/golden.rs (target/debug/deps/golden-test)',
  '2026-12-01T16:00:04.0Z test every_ei7_sample_matches_golden ... ok',
  '2026-12-01T16:00:05.0Z test sqlite_copy_matches_access ... ok',
  '2026-12-01T16:00:06.0Z test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 13.52s',
].join('\n');

export const V11_SQLSERVER_LOG = [
  '2026-12-01T16:00:00.0Z running 3 tests',
  '2026-12-01T16:00:01.0Z test bad_password_is_sqlserver_auth_without_details ... ok',
  '2026-12-01T16:00:02.0Z test connection_not_persisted ... ok',
  '2026-12-01T16:00:03.0Z test sqlserver_copy_matches_access_hashes ... ok',
  '2026-12-01T16:00:04.0Z test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 3.62s',
].join('\n');

export const V11_R_EXPORT_LOG = [
  '2026-12-01T16:00:00.0Z for case in freq_agegrp tables_agegrp_vanilla means_age_sex; do',
  '2026-12-01T16:00:00.1Z echo "missing working-view case artifact: $case is missing $f"',
  '2026-12-01T16:04:00.0Z r-export: ran 141 scripts',
  '2026-12-01T16:04:01.0Z compare: 8988 statistics verified',
].join('\n');

export const V11_DESKTOP_LINUX_LOG = [
  '2026-12-01T16:00:00.0Z [0-0] [smoke] app rendered',
  '2026-12-01T16:00:10.0Z [0-0] [smoke] database file is encrypted',
  '2026-12-01T16:00:11.0Z Spec Files:\t 1 passed, 1 total (100% completed) in 00:01:09',
].join('\n');

export function buildV11Input(overrides = {}) {
  return {
    source: {
      url: V11_URL,
      id: 46687790438,
      attempt: 1,
      sha: V11_SHA,
      event: 'push',
      conclusion: 'success',
      workflow: 'app',
    },
    generatedByUrl:
      'https://github.com/dorrabbkhan/Epiora/actions/runs/99999999999',
    gatesMd: V11_GATES_MD,
    summaryMd: V11_SUMMARY_MD,
    appJobLog: V11_APP_JOB_LOG,
    earlierAttempts: [],
    importRun: {
      id: 46687790683,
      url: V11_IMPORT_URL,
      conclusion: 'success',
      jobLog: 'size="$(scripts/wasm-size.sh "$f" 573616)"\n',
    },
    engineRun: {
      id: 46687790714,
      url: V11_ENGINE_URL,
      conclusion: 'success',
      validationMd: V11_ENGINE_MD,
      validationJson: V11_ENGINE_JSON,
      jobLog: V11_ENGINE_JOB_LOG,
      parity: V11_ENGINE_PARITY,
    },
    rExportRun: {
      id: 46687790564,
      url: V11_R_EXPORT_URL,
      conclusion: 'success',
      jobLog: V11_R_EXPORT_LOG,
    },
    desktopRun: {
      id: 46687790498,
      url: V11_DESKTOP_URL,
      conclusion: 'success',
      artifacts: [
        { name: `epiora-desktop-ubuntu-24.04-${V11_SHA}`, size_in_bytes: 206696638 },
        { name: `epiora-desktop-windows-latest-${V11_SHA}`, size_in_bytes: 8802234 },
        { name: `epiora-desktop-macos-latest-${V11_SHA}`, size_in_bytes: 8611246 },
      ],
      linuxBundleJobLog: V11_DESKTOP_LINUX_LOG,
    },
    legacyRun: {
      id: 46688044438,
      url: V11_LEGACY_URL,
      conclusion: 'success',
      mdbConclusion: 'success',
      sqlserverConclusion: 'success',
      mdbJobLog: V11_LEGACY_MDB_LOG,
      sqlserverJobLog: V11_SQLSERVER_LOG,
    },
    ...overrides,
  };
}
