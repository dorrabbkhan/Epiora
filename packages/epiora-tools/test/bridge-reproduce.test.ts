// Bridge receipt reproduction (v1.2 spec §4.6): open_file → analysis
// receipt → reproduce must re-run the bridge mapper and match every
// root and repeat-child dataset hash.

import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allTools } from '../src/index.ts';
import { AccessPolicy } from '../src/access.ts';
import { SessionStore } from '../src/session.ts';
import { engines } from '../src/engines.ts';
import type { Tool, ToolContext } from '../src/define.ts';

function fixture(relative: string): string {
  return fileURLToPath(new URL(`../../../fixtures/bridge/${relative}`, import.meta.url));
}

async function context(...roots: string[]): Promise<ToolContext> {
  return {
    engines: engines(),
    sessions: new SessionStore(),
    access: await AccessPolicy.create(roots),
    allowRows: false,
  };
}

function tool(name: string): Tool {
  const found = allTools().find((candidate) => candidate.name === name);
  assert.ok(found, `${name} is exposed`);
  return found;
}

interface BridgeCase {
  label: string;
  dataPath: string;
  companionPath: string;
  companionInput: 'form_path' | 'dictionary_path';
  minimumDatasets: number;
}

const cases: BridgeCase[] = [
  {
    label: 'kobo',
    dataPath: fixture('kobo/epiora_bridge_kobo/export.xlsx'),
    companionPath: fixture('kobo/epiora_bridge_kobo/kobo_v2.xlsx'),
    companionInput: 'form_path',
    minimumDatasets: 2,
  },
  {
    label: 'odk',
    dataPath: fixture('odk/epiora_bridge_odk/submissions.csv.zip'),
    companionPath: fixture('odk/epiora_bridge_odk/odk_v1.xlsx'),
    companionInput: 'form_path',
    minimumDatasets: 2,
  },
  {
    label: 'redcap validation types',
    dataPath: fixture('redcap/validation-types-1/data.csv'),
    companionPath: fixture('redcap/validation-types-1/dictionary.csv'),
    companionInput: 'dictionary_path',
    minimumDatasets: 1,
  },
  {
    label: 'redcap repeating instruments',
    dataPath: fixture('redcap/longitudinal-with-repeating-instrument/data.csv'),
    companionPath: fixture('redcap/longitudinal-with-repeating-instrument/dictionary.csv'),
    companionInput: 'dictionary_path',
    minimumDatasets: 3,
  },
];

interface OpenedDataset {
  dataset_id: string;
  name: string;
  content_hash: string;
}

function filesFor(testCase: BridgeCase): Array<{ name: string; path: string }> {
  return [testCase.dataPath, testCase.companionPath].map((file) => ({
    name: path.basename(file),
    path: file,
  }));
}

async function freqEnvelope(
  ctx: ToolContext,
  sessionId: string,
  dataset: OpenedDataset,
): Promise<{ result: unknown; receipt: unknown; variable: string }> {
  const described = await tool('describe_dataset').handler(
    { session_id: sessionId, dataset_id: dataset.dataset_id },
    ctx,
  );
  const fields = (described.result as { fields: Array<{ name: string; type: string }> }).fields;
  const variable = fields.find((field) => field.type === 'boolean')?.name
    ?? fields.find((field) => field.name === 'redcap_arm')?.name
    ?? fields[0]?.name;
  assert.ok(variable, `${dataset.name} has a variable`);
  const out = await tool('freq').handler(
    { session_id: sessionId, dataset_id: dataset.dataset_id, variables: [variable] },
    ctx,
  );
  return { result: out.result, receipt: out.receipt, variable };
}

async function assertRoundTrip(testCase: BridgeCase): Promise<void> {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const ctx = await context(root);
  const opened = await tool('open_file').handler(
    {
      path: testCase.dataPath,
      [testCase.companionInput]: testCase.companionPath,
    },
    ctx,
  );
  const openResult = opened.result as {
    session_id: string;
    datasets: OpenedDataset[];
  };
  assert.ok(
    openResult.datasets.length >= testCase.minimumDatasets,
    `${testCase.label} produced its root and repeat-child datasets`,
  );

  for (const dataset of openResult.datasets) {
    const analysis = await freqEnvelope(ctx, openResult.session_id, dataset);
    const reproduced = await tool('reproduce').handler(
      {
        result: analysis.result,
        receipt: analysis.receipt,
        files: filesFor(testCase),
      },
      await context(root),
    );
    assert.equal(
      (reproduced.result as { status?: string }).status,
      'match',
      `${testCase.label}/${dataset.name}/${analysis.variable} reproduces`,
    );
  }
}

for (const testCase of cases) {
  test(`reproduce_matches_${testCase.label.replaceAll(' ', '_')}_bridge_datasets`, async () => {
    await assertRoundTrip(testCase);
  });
}

test('altered_export_byte_is_receipt_mismatch', async () => {
  const testCase = cases[0]!;
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const ctx = await context(root);
  const opened = await tool('open_file').handler(
    { path: testCase.dataPath, form_path: testCase.companionPath },
    ctx,
  );
  const openResult = opened.result as { session_id: string; datasets: OpenedDataset[] };
  const analysis = await freqEnvelope(ctx, openResult.session_id, openResult.datasets[0]!);

  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-bridge-altered-'));
  const alteredPath = path.join(dir, path.basename(testCase.dataPath));
  copyFileSync(testCase.dataPath, alteredPath);
  const altered = readFileSync(alteredPath);
  altered[altered.length - 1] = altered[altered.length - 1]! ^ 0x01;
  writeFileSync(alteredPath, altered);

  await assert.rejects(
    tool('reproduce').handler(
      {
        result: analysis.result,
        receipt: analysis.receipt,
        files: [
          { name: path.basename(alteredPath), path: alteredPath },
          { name: path.basename(testCase.companionPath), path: testCase.companionPath },
        ],
      },
      await context(root, dir),
    ),
    (error: unknown) => {
      assert.equal((error as { code?: unknown }).code, 'receipt_mismatch');
      return true;
    },
  );
});
