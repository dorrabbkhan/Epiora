// Sample inputs for the v1.2 validation-report tests (v1.2 plan
// Task 21): artifacts and job-log fragments shaped like the owner-named
// source runs. `buildV12Input` assembles the pure renderer input without
// network access.

import {
  buildV11Input,
  V11_APP_JOB_LOG,
  V11_DESKTOP_LINUX_LOG,
  V11_ENGINE_MD,
  V11_LEGACY_MDB_LOG,
  V11_R_EXPORT_LOG,
  V11_SQLSERVER_LOG,
  V11_SUMMARY_MD,
} from './validation-report-v1.1.fixtures.mjs';

export const V12_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51973687387';
export const V12_ENGINE_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51973687293';
export const V12_DESKTOP_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51973687315';
export const V12_IMPORT_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51973687340';
export const V12_LEGACY_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51973772359';
export const V12_TOOLS_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51794976319';
export const V12_BRIDGE_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51350155566';
export const V12_R_EXPORT_URL =
  'https://github.com/dorrabbkhan/Epiora/actions/runs/51350004166';
export const V12_SHA = '137ab7cd0d5bc362cb449498c8ffda21f12c5198';
export const V12_TOOLS_SHA = '5fcbaa4b3b04f8fd7fc13ae2b2ae68c2dc611d4d';
export const V12_BRIDGE_SHA = '04b645ff885f359ac4d9523080019b927ca07d3d';
export const V12_R_EXPORT_SHA = 'a9188cf23cf9d0374016e8e302fb8d34548b6063';

export const V12_GATES_MD = [
  '### Perf gates — owner thresholds',
  '',
  '| scenario | ok | failed | skipped | median ms | threshold ms | verdict |',
  '|---|---|---|---|---|---|---|',
  '| import_1m | 10 | 0 | 0 | 70833.9 | 89550 | PASS |',
  '| open_tables_1m | 10 | 0 | 0 | 2376.5 | 2874 | PASS |',
  '| means_1m | 10 | 0 | 0 | 2034.3 | 3173 | PASS |',
  '| legacy_import_large | 10 | 0 | 0 | 3242.1 | 5343 | PASS |',
  '| logistic_large | 10 | 0 | 0 | 1820.4 | 2932 | PASS |',
  '',
].join('\n');

export const V12_SUMMARY_MD = V11_SUMMARY_MD.replace(
  '| legacy_import_large | 5 | 0 | 0 | ms | 2603.3 | 2701.8 |',
  '| legacy_import_large | 10 | 0 | 0 | ms | 3242.1 | 3302.6 |\n' +
    '| logistic_large | 10 | 0 | 0 | ms | 1820.4 | 1990.2 |',
).replace('781385', '1067530').replace('521469', '538275');

export const V12_APP_JOB_LOG = V11_APP_JOB_LOG.replace(
  'first-load budget: 781385 bytes',
  'first-load budget: 1067530 bytes',
);

export const V12_ENGINE_JSON = {
  engine_version: '1.0.0',
  commit: V12_SHA,
  run_url: V12_ENGINE_URL,
  statistics: [
    {
      id: 'two_by_two.odds_ratio.mle',
      method: 'fixtures/R/tables.R',
      class: 'closed_form',
      references: { r: 'R 4.6.2: epitools' },
      cases: 40,
      worst_error: 1.2e-10,
    },
    {
      id: 'regress.coef.<term>',
      method: 'fixtures/R/model.R',
      class: 'closed_form',
      references: { r: 'R version 4.6.2: stats 4.6.2', ei7: 'Epi Info 7.2.7.0' },
      cases: 8,
      worst_error: 9.237192513229904e-12,
    },
    {
      id: 'regress.r_squared',
      method: 'fixtures/R/model.R',
      class: 'closed_form',
      references: { r: 'R version 4.6.2: stats 4.6.2' },
      cases: 8,
      worst_error: 4.459184563249321e-16,
    },
    {
      id: 'logistic.coef.<term>',
      method: 'fixtures/R/model.R',
      class: 'iterative',
      references: { r: 'R version 4.6.2: stats 4.6.2', ei7: 'Epi Info 7.2.7.0' },
      cases: 10,
      worst_error: 5.899248931589249e-15,
    },
    {
      id: 'logistic.or.<term>',
      method: 'fixtures/R/model.R',
      class: 'iterative',
      references: { r: 'R version 4.6.2: stats 4.6.2' },
      cases: 10,
      worst_error: 3.587741777555017e-15,
    },
    {
      id: 'logistic.iterations',
      method: 'fixtures/R/model.R',
      class: 'iterative',
      references: { r: 'R version 4.6.2: stats 4.6.2' },
      cases: 10,
      worst_error: 0,
    },
  ],
};

export const V12_ENGINE_JOB_LOG = [
  '2026-12-26T16:00:01.0Z test every_reference_program_step_matches ... ok',
  '2026-12-26T16:00:02.0Z epiora-legacy-wasm: 135701',
  '2026-12-26T16:00:03.0Z epiora-lang-wasm: 237842',
  '2026-12-26T16:00:04.0Z epiora-bridge-wasm: 302279',
  '2026-12-26T16:00:05.0Z epiora-model-wasm: 326993',
  '2026-12-26T16:00:06.0Z mdb: 46806',
  '2026-12-26T16:00:07.0Z      Running unittests src/lib.rs (target/debug/deps/epiora_bridge-a8c21483b06d0176)',
  '2026-12-26T16:00:08.0Z test select_multiple_space_separated_splits_to_choice_fields ... ok',
  '2026-12-26T16:00:09.0Z test multilingual_labels_keep_default_and_others ... ok',
  '2026-12-26T16:00:10.0Z test redcap_checkbox_columns_group_under_field ... ok',
  '2026-12-26T16:00:11.0Z test redcap_date_mdy_parses_by_validation ... ok',
  '2026-12-26T16:00:12.0Z test result: ok. 24 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s',
  '2026-12-26T16:00:13.0Z      Running unittests src/lib.rs (target/debug/deps/epiora_bridge_wasm-b18a7d230b24f5c8)',
].join('\n');

export const V12_EI7_ROWS = [
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'coef', '(intercept)', '-1.7917594692280046', '-1.7916'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'coef', 'VANILLA=TRUE', '3.155064312122876', '3.1549'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'or', 'VANILLA=TRUE', '23.454545454536753', '23.4501'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'or_ci_lower', 'VANILLA=TRUE', '5.8411921504465605', '5.8405'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'or_ci_upper', 'VANILLA=TRUE', '94.17866906447756', '94.1541'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'se', 'VANILLA=TRUE', '0.709262727136953', '0.7092'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'z', '(intercept)', '-2.873207561852827', '-2.8731'],
  ['logistic:L7', 'LOGISTIC ILL = VANILLA', 'z', 'VANILLA=TRUE', '4.448371797089597', '4.4483'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'coef', '(intercept)', '-7.027948739579595', '-7.0277'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'coef', 'SMK=TRUE', '0.851305372404171', '0.8512'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'or', 'SMK=TRUE', '2.342702956605391', '2.3424'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'or_ci_lower', 'SMK=TRUE', '1.2986570339261967', '1.2985'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'or_ci_upper', 'SMK=TRUE', '4.226102041964946', '4.2255'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'z', '(intercept)', '-6.3502110500083075', '-6.3501'],
  ['logistic:L9', 'LOGISTIC CHD = AGE CHL SMK', 'z', 'SMK=TRUE', '2.8281346476812548', '2.8278'],
];

export const V12_DECISIONS_MD = [
  '### v1.2 Task 7 — regression method choices',
  '',
  '| case | statistic | term | engine | EI7 | R |',
  '|---|---|---|---:|---:|---|',
  ...V12_EI7_ROWS.map(([key, command, statistic, term, engine, ei7]) =>
    `| ${key} \`${command}\` | \`${statistic}\` | \`${term}\` | ${engine} | ${ei7} | n/a |`),
  '',
  '#### 1. Dummy reference level and bare binary predictors',
  '',
].join('\n');

export const V12_EI7_COMPARISON_LOG = [
  ...V12_EI7_ROWS.map(([key, , statistic, term, engine, ei7]) => {
    const outputCase = key.replace(':', '/').replace(/^(\w+)\//, 'ei7/$1/');
    return `case=${outputCase} statistic=${statistic} term=${term} engine=${engine} ei7=${ei7}`;
  }),
  'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 3 filtered out; finished in 0.42s',
].join('\n');

const toolNames = [
  'tool_result_equals_engine_bytes',
  'regression_corpus_json_equals_engine_bytes',
  'sdk_conformance_official_client',
  'no_network_calls',
  'r_script_present_where_contract_says',
  'outputs_validate_against_task10_schemas',
  'windows_paths_with_spaces_and_unicode_allowed',
  'freq_on_unique_id_field_needs_allow_rows',
  'regress_tool_equals_engine_bytes',
  'logistic_tool_equals_engine_bytes',
];

export const V12_TOOLS_TEST_LOG = [
  ...toolNames.map((name) => `2026-12-25T13:54:00.0Z ✔ ${name} (10.0ms)`),
  '2026-12-25T13:54:59.0Z ℹ tests 59',
  '2026-12-25T13:54:59.1Z ℹ pass 59',
  '2026-12-25T13:54:59.2Z ℹ fail 0',
].join('\n');

export const V12_NPX_LOG =
  '2026-12-25T13:51:24.4984145Z npx smoke passed in /tmp/epiora-npx-smoke-qyw6he: MCP tools @epiora/mcp, CLI calc proportion';

export const V12_BRIDGE_TEST_LOG = [
  '2026-12-23T14:08:49.2346160Z running 14 tests',
  '2026-12-23T14:08:49.3049210Z test pull_replays_recorded_responses_to_golden ... ok',
  '2026-12-23T14:08:49.3305915Z test token_never_in_logs_store_or_errors ... ok',
  '2026-12-23T14:08:49.3306451Z test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.10s',
  '2026-12-23T14:08:51.5225312Z ✔ open_file_imports_kobo_export_with_xlsform_companion (63.478579ms)',
  '2026-12-23T14:08:51.5304089Z ✔ open_file_infers_odk_zip_export_with_xlsform_companion (8.266692ms)',
  '2026-12-23T14:08:51.5350613Z ✔ open_file_imports_redcap_raw_export_with_dictionary_companion (4.860032ms)',
  '2026-12-23T14:08:51.5533406Z ℹ tests 3',
  '2026-12-23T14:08:51.5534724Z ℹ pass 3',
  '2026-12-23T14:08:51.5534877Z ℹ fail 0',
  '2026-12-23T14:10:19.1158708Z  ✓  unit src/bridge/bridge-client.test.ts (4 tests) 4ms',
  '2026-12-23T14:10:23.5594923Z  ✓  store-opfs (chromium) src/bridge/bridge.browser.test.ts (9 tests) 2696ms',
].join('\n');

export function buildV12Input(overrides = {}) {
  const base = buildV11Input();
  const input = {
    ...base,
    source: {
      ...base.source,
      url: V12_URL,
      id: 51973687387,
      sha: V12_SHA,
    },
    gatesMd: V12_GATES_MD,
    summaryMd: V12_SUMMARY_MD,
    appJobLog: V12_APP_JOB_LOG,
    importRun: {
      ...base.importRun,
      id: 51973687340,
      url: V12_IMPORT_URL,
      sha: V12_SHA,
    },
    engineRun: {
      ...base.engineRun,
      id: 51973687293,
      url: V12_ENGINE_URL,
      sha: V12_SHA,
      validationMd: V11_ENGINE_MD,
      validationJson: V12_ENGINE_JSON,
      jobLog: V12_ENGINE_JOB_LOG,
    },
    rExportRun: {
      ...base.rExportRun,
      id: 51350004166,
      url: V12_R_EXPORT_URL,
      sha: V12_R_EXPORT_SHA,
      jobLog: V11_R_EXPORT_LOG,
    },
    desktopRun: {
      ...base.desktopRun,
      id: 51973687315,
      url: V12_DESKTOP_URL,
      sha: V12_SHA,
      linuxBundleJobLog: V11_DESKTOP_LINUX_LOG,
    },
    legacyRun: {
      ...base.legacyRun,
      id: 51973772359,
      url: V12_LEGACY_URL,
      sha: V12_SHA,
      mdbJobLog: V11_LEGACY_MDB_LOG,
      sqlserverJobLog: V11_SQLSERVER_LOG,
    },
    toolsRun: {
      id: 51794976319,
      url: V12_TOOLS_URL,
      sha: V12_TOOLS_SHA,
      conclusion: 'success',
      testJobs: ['ubuntu-24.04', 'windows-latest', 'macos-latest'].map((os) => ({
        os,
        name: `test (${os})`,
        conclusion: 'success',
        log: V12_TOOLS_TEST_LOG,
      })),
      smokeJobs: ['ubuntu-24.04', 'windows-latest', 'macos-latest'].map((os) => ({
        os,
        name: `npx_smoke (${os})`,
        conclusion: 'success',
        log: V12_NPX_LOG,
      })),
    },
    bridgeRun: {
      id: 51350155566,
      url: V12_BRIDGE_URL,
      sha: V12_BRIDGE_SHA,
      conclusion: 'success',
      testConclusion: 'success',
      testJobLog: V12_BRIDGE_TEST_LOG,
      liveSmokeConclusion: 'success',
      liveSmokeJobLog: '',
      liveSmokeSteps: [
        { name: 'Kobo live smoke', conclusion: 'skipped' },
        { name: 'ODK live smoke', conclusion: 'skipped' },
        { name: 'REDCap live smoke', conclusion: 'skipped' },
      ],
    },
    ei7RegressionLog: V12_EI7_COMPARISON_LOG,
    decisionsMd: V12_DECISIONS_MD,
  };
  return { ...input, ...overrides };
}
