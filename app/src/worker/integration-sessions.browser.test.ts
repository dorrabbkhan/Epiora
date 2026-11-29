// Cleaning-session integration tests (v1.1 Task 16 fix rounds):
// program READ semantics, receipt-v4 boundaries and PERMANENT DEFINE
// persistence against the real worker, store and wasm engines.

import { afterEach, describe, expect, it } from 'vitest';
import initEngine from '@engine/epiora_wasm';
import * as engineWasm from '@engine/epiora_wasm';
import engineWasmUrl from '@engine/epiora_wasm_bg.wasm?url';
import {
  csv,
  importFile,
  KEY_ID,
  openHarness,
  spawn,
  terminateSpawned,
  untilStore,
} from './integration-helpers';
import * as changes from '../store/repo/changes';
import * as records from '../store/repo/records';
import * as versions from '../store/repo/versions';
import type { ProgramEvent } from './api';
import type { FreqResult } from '@engine-types/FreqResult';
import type { ProcOutput } from '@engine-types/ProcOutput';

let enginePromise: Promise<typeof engineWasm> | null = null;

function testEngine(): Promise<typeof engineWasm> {
  enginePromise ??= initEngine(engineWasmUrl).then(() => engineWasm);
  return enginePromise;
}

afterEach(terminateSpawned);

describe('language session integration', () => {
  it('read_switches_source_resets_recipe_and_procedures_use_the_new_dataset', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const first = await importFile(
      api,
      project.id,
      'first.csv',
      csv('ID,ILL\n1,1\n2,1\n'),
      KEY_ID,
    );
    const second = await importFile(
      api,
      project.id,
      'second.csv',
      csv('ID,ILL\n1,0\n2,0\n3,0\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, first.datasetId, 1);

    const events: ProgramEvent[] = [];
    const result = await api.runProgram(
      session.sessionId,
      'SELECT ILL = 1\nREAD second\nFREQ ILL\n',
      (event) => events.push(event),
    );

    expect(result.state.steps).toEqual([]);
    const run = events.find((event) => event.kind === 'run')?.run;
    expect(run?.datasetId).toBe(second.datasetId);
    expect(run?.version).toBe(1);
    expect(run?.receipt.dataset?.id).toBe(second.datasetId);
    expect(run?.receipt.dataset?.version).toBe(1);
    const page = await api.getSessionPage(session.sessionId, 0, 10);
    expect(page.total).toBe(3);
    expect(page.rows).toEqual([
      ['1', '0'],
      ['2', '0'],
      ['3', '0'],
    ]);
  });

  it('write_session_commits_canonical_records_and_recipe', async () => {
    const db = `t-${crypto.randomUUID()}`;
    const api = spawn(db);
    const project = await api.createProject('p');
    const first = await importFile(
      api,
      project.id,
      'd.csv',
      csv('ID,AGE\n1,20\n2,30\n3,40\n4,10\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, first.datasetId, 1);
    await api.applyCommand(session.sessionId, 'SELECT AGE >= 30');
    const written = await api.writeSession(session.sessionId);
    expect(written.version).toBe(2);

    const direct = await api.getVersionPage(first.datasetId, 2, 0, 10);
    expect(direct.total).toBe(2);
    expect(direct.rows).toEqual([
      ['2', '30'],
      ['3', '40'],
    ]);

    terminateSpawned();
    const store = await openHarness(db);
    expect(await records.pageJson(store, first.datasetId, 0, 10)).toEqual([
      '{"AGE":{"type":"integer","value":30},"ID":{"type":"integer","value":2}}',
      '{"AGE":{"type":"integer","value":40},"ID":{"type":"integer","value":3}}',
    ]);
    expect(await changes.countByDataset(store, first.datasetId, 'insert')).toBe(6);
    const importRows = await store.query(
      'SELECT settings FROM imports WHERE dataset_id = ? AND version = 2',
      [first.datasetId],
    );
    expect(importRows).toHaveLength(1);
    const provenance = JSON.parse(String(importRows[0]!.settings)) as Record<string, unknown>;
    expect(provenance['source']).toBe('working_view');
    expect(provenance['recipe_text']).toContain('SELECT (AGE >= 30)');
    expect(provenance['recipe_sha256']).toMatch(/^[0-9a-f]{64}$/);
    const versionRows = await store.query(
      'SELECT source_sha256, content_hash FROM dataset_versions WHERE dataset_id = ? AND version = 2',
      [first.datasetId],
    );
    expect(String(versionRows[0]!.source_sha256)).toBe(String(versionRows[0]!.content_hash));

    // The canonical records really are the source of truth: corrupt the
    // derived snapshot, then the normal version reader rebuilds it and
    // still returns the written rows.
    await store.exec(
      'UPDATE dataset_versions SET snapshot = ? WHERE dataset_id = ? AND version = 2',
      [new TextEncoder().encode('corrupted'), first.datasetId],
    );
    await store.close();

    const api2 = spawn(db);
    const rebuilt = await untilStore(() => api2.getVersionPage(first.datasetId, 2, 0, 10));
    expect(rebuilt.total).toBe(2);
    expect(rebuilt.rows).toEqual([
      ['2', '30'],
      ['3', '40'],
    ]);
  });


  it('receipt_v4_only_with_steps', async () => {
    const db = `t-${crypto.randomUUID()}`;
    const api = spawn(db);
    const project = await api.createProject('p');
    const imported = await importFile(
      api,
      project.id,
      'first.csv',
      csv('ID,ILL\n1,1\n2,0\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, imported.datasetId, 1);
    const options = {
      variables: ['ILL'],
      stratify_by: null,
      include_missing: false,
      ci_method: 'clopper_pearson' as const,
    };

    const emptyEvents: ProgramEvent[] = [];
    await api.runProgram(session.sessionId, 'FREQ ILL\n', (event) => emptyEvents.push(event));
    const emptyRun = emptyEvents.find((event) => event.kind === 'run')?.run;
    expect(emptyRun?.receipt.receipt_version).toBe(2);
    expect(emptyRun?.receipt.working_view).toBeUndefined();

    await api.applyCommand(session.sessionId, 'SELECT ILL = 1');
    const steppedEvents: ProgramEvent[] = [];
    await api.runProgram(session.sessionId, 'FREQ ILL\n', (event) => steppedEvents.push(event));
    const steppedRun = steppedEvents.find((event) => event.kind === 'run')?.run;
    expect(steppedRun?.receipt.receipt_version).toBe(4);
    expect(steppedRun?.receipt.working_view?.recipe_text).toContain('SELECT (ILL = 1)');

    terminateSpawned();
    const store = await openHarness(db);
    const snapshot = await versions.snapshot(store, imported.datasetId, 1);
    expect(snapshot).not.toBeNull();
    const eng = await testEngine();
    const handle = eng.datasetFromSnapshot(imported.datasetId, 1, snapshot!);
    try {
      const plain = eng.freq(handle, options, {
        timestamp: emptyRun!.receipt.timestamp,
        project: { id: project.id, name: project.name },
        working_view: null,
      }) as ProcOutput<FreqResult>;
      expect(plain.receipt.receipt_sha256).toBe(emptyRun!.receiptSha256);
    } finally {
      handle.free();
      await store.close();
    }
  });

  it('permanent_define_enters_a_fresh_session_on_another_dataset', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const first = await importFile(
      api,
      project.id,
      'first.csv',
      csv('ID,X\n1,10\n'),
      KEY_ID,
    );
    const second = await importFile(
      api,
      project.id,
      'second.csv',
      csv('ID,X\n1,20\n2,30\n'),
      KEY_ID,
    );
    const third = await importFile(api, project.id, 'third.csv', csv('ID,X\n1,40\n'), KEY_ID);
    const firstSession = await api.openSession(project.id, first.datasetId, 1);
    await api.runProgram(firstSession.sessionId, 'DEFINE P = 42 PERMANENT\n', () => {});

    const opened = await api.openOrResumeSession(project.id, second.datasetId, 1);
    expect(opened.state.steps).toContain('DEFINE P = 42 PERMANENT');
    const before = await api.getSessionPage(opened.sessionId, 0, 10);
    expect(before.columns.map((column) => column.name)).toContain('P');

    const state = await api.applyCommand(opened.sessionId, 'ASSIGN P = X + 1');
    expect(state.steps).toContain('ASSIGN P = (X + 1)');
    const after = await api.getSessionPage(opened.sessionId, 0, 10);
    const p = after.columns.findIndex((column) => column.name === 'P');
    expect(after.rows.map((row) => row[p])).toEqual(['21', '31']);

    await api.applyCommand(opened.sessionId, 'UNDEFINE P');
    const reopened = await api.openOrResumeSession(project.id, third.datasetId, 1);
    expect(reopened.state.steps).not.toContain('DEFINE P = 42 PERMANENT');
    const thirdPage = await api.getSessionPage(reopened.sessionId, 0, 10);
    expect(thirdPage.columns.map((column) => column.name)).not.toContain('P');
  });
});
