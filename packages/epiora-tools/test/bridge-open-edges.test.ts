// Receipt-v5 edge shape for bridge imports: exact duplicate
// file–dataset edges are emitted once even when two mapped datasets
// have identical content.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allTools } from '../src/index.ts';
import { AccessPolicy } from '../src/access.ts';
import { SessionStore } from '../src/session.ts';
import { engines } from '../src/engines.ts';
import { xlsxBytes } from './xlsx-testkit.ts';

test('bridge_source_edges_emit_exact_duplicates_once', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-bridge-edges-'));
  const form = xlsxBytes([
    [
      'survey',
      [
        ['type', 'name', 'label'],
        ['integer', 'case_id', 'Case ID'],
        ['begin_repeat', 'members_a', 'Members A'],
        ['end_repeat', 'members_a', ''],
        ['begin_repeat', 'members_b', 'Members B'],
        ['end_repeat', 'members_b', ''],
      ],
    ],
    ['settings', [['form_id'], ['main']]],
  ]);
  const exportBytes = xlsxBytes([
    [
      'main',
      [
        ['_uuid', 'case_id'],
        ['u1', '1'],
      ],
    ],
    ['members_a', []],
    ['members_b', []],
  ]);
  const formPath = path.join(dir, 'form.xlsx');
  const exportPath = path.join(dir, 'export.xlsx');
  writeFileSync(formPath, form);
  writeFileSync(exportPath, exportBytes);

  const tool = allTools().find((candidate) => candidate.name === 'open_file');
  assert.ok(tool);
  const out = await tool.handler(
    { path: exportPath, form_path: formPath },
    {
      engines: engines(),
      sessions: new SessionStore(),
      access: await AccessPolicy.create([dir]),
      allowRows: false,
    },
  );
  const result = out.result as {
    datasets: Array<{ name: string; content_hash: string }>;
    source: Array<{ name: string; size: number; sha256: string; dataset_hash: string }>;
  };
  assert.deepEqual(result.datasets.map((dataset) => dataset.name), ['main', 'members_a', 'members_b']);
  assert.equal(result.datasets[1]!.content_hash, result.datasets[2]!.content_hash);

  const childHash = result.datasets[1]!.content_hash;
  for (const name of ['export.xlsx', 'form.xlsx']) {
    assert.equal(
      result.source.filter((edge) => edge.name === name && edge.dataset_hash === childHash).length,
      1,
      `${name} must have exactly one edge for the duplicated child content hash`,
    );
  }
  const identities = new Set(
    result.source.map((edge) => `${edge.name}\0${edge.size}\0${edge.sha256}\0${edge.dataset_hash}`),
  );
  assert.equal(identities.size, result.source.length);
});
