// Bridge export-file opening in the tool layer (v1.2 Task 17a):
// open_file consumes an export plus its XLSForm/REDCap dictionary
// companion, returns every mapped dataset and receipt-v5 file–dataset
// edges without exposing row data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allTools } from '../src/index.ts';
import { AccessPolicy } from '../src/access.ts';
import { SessionStore } from '../src/session.ts';
import { engines } from '../src/engines.ts';

function fixture(path: string): string {
  return fileURLToPath(new URL(`../../../fixtures/bridge/${path}`, import.meta.url));
}

function golden(path: string): {
  datasets: Array<{ name: string; row_count: number; content_hash: string }>;
} {
  return JSON.parse(readFileSync(fixture(`golden/${path}`), 'utf8'));
}

async function open(input: Record<string, string>) {
  const tool = allTools().find((candidate) => candidate.name === 'open_file');
  assert.ok(tool);
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const out = await tool.handler(input, {
    engines: engines(),
    sessions: new SessionStore(),
    access: await AccessPolicy.create([root]),
    allowRows: false,
  });
  return out.result as {
    datasets: Array<{ name?: string; row_count: number; content_hash: string }>;
    source: Array<{ name: string; dataset_hash: string }>;
    import_report?: Record<string, unknown>;
  };
}

function assertGolden(
  result: { datasets: Array<{ row_count: number; content_hash: string }> },
  expected: { datasets: Array<{ row_count: number; content_hash: string }> },
): void {
  assert.deepEqual(
    result.datasets.map((dataset) => [dataset.row_count, dataset.content_hash]),
    expected.datasets.map((dataset) => [dataset.row_count, dataset.content_hash]),
  );
}

function assertEdges(
  result: {
    datasets: Array<{ content_hash: string }>;
    source: Array<{ name: string; dataset_hash: string }>;
  },
  dataName: string,
  metadataName: string,
): void {
  const count = result.datasets.length;
  assert.equal(result.source.length, count * 2);
  for (const [index, dataset] of result.datasets.entries()) {
    assert.equal(result.source[index]!.name, dataName);
    assert.equal(result.source[index]!.dataset_hash, dataset.content_hash);
    assert.equal(result.source[count + index]!.name, metadataName);
    assert.equal(result.source[count + index]!.dataset_hash, dataset.content_hash);
  }
}

test('open_file_imports_kobo_export_with_xlsform_companion', async () => {
  const result = await open({
    path: fixture('kobo/epiora_bridge_kobo/export.xlsx'),
    form_path: fixture('kobo/epiora_bridge_kobo/kobo_v2.xlsx'),
  });
  assertGolden(result, golden('kobo-epiora_bridge_kobo.json'));
  assertEdges(result, 'export.xlsx', 'kobo_v2.xlsx');
  const report = result.import_report as {
    kind?: string;
    platform?: string;
    report?: { value_labels?: Record<string, Record<string, Record<string, string>>> };
  };
  assert.equal(report.kind, 'bridge_import');
  assert.equal(report.platform, 'kobo');
  assert.equal(report.report?.value_labels?.epiora_bridge_kobo?.symptoms?.rash, 'Rash');
});

test('open_file_infers_odk_zip_export_with_xlsform_companion', async () => {
  const result = await open({
    path: fixture('odk/epiora_bridge_odk/submissions.csv.zip'),
    form_path: fixture('odk/epiora_bridge_odk/odk_v1.xlsx'),
  });
  assertGolden(result, golden('odk-epiora_bridge_odk.json'));
  assertEdges(result, 'submissions.csv.zip', 'odk_v1.xlsx');
  assert.equal((result.import_report as { platform?: string }).platform, 'odk');
});

test('open_file_imports_redcap_raw_export_with_dictionary_companion', async () => {
  const result = await open({
    path: fixture('redcap/validation-types-1/data.csv'),
    dictionary_path: fixture('redcap/validation-types-1/dictionary.csv'),
  });
  assertGolden(result, golden('redcap-validation-types-1.json'));
  assertEdges(result, 'data.csv', 'dictionary.csv');
  assert.equal((result.import_report as { platform?: string }).platform, 'redcap');
});
