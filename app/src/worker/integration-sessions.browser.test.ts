// Cleaning-session integration tests (v1.1 Task 16 fix rounds):
// program READ semantics, receipt-v4 boundaries and PERMANENT DEFINE
// persistence against the real worker, store and wasm engines.

import { strFromU8, unzipSync } from 'fflate';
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
  terminateAndCleanSpawned,
  terminateSpawned,
  untilStore,
} from './integration-helpers';
import * as changes from '../store/repo/changes';
import * as records from '../store/repo/records';
import * as versions from '../store/repo/versions';
import type { ProgramEvent } from './api';
import type { FreqResult } from '@engine-types/FreqResult';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ProcOutput } from '@engine-types/ProcOutput';

let enginePromise: Promise<typeof engineWasm> | null = null;

function testEngine(): Promise<typeof engineWasm> {
  enginePromise ??= initEngine(engineWasmUrl).then(() => engineWasm);
  return enginePromise;
}

afterEach(terminateAndCleanSpawned);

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
    expect(
      (result.state as {
        source?: { datasetId?: string; name?: string; version?: number };
      }).source,
    ).toMatchObject({ datasetId: second.datasetId, name: 'second', version: 1 });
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

  it('program_models_route_to_model_wasm_with_receipt_v4', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const imported = await importFile(
      api,
      project.id,
      'model.csv',
      csv(
        'ID,Y,X,ILL\n' +
          '1,10,1,0\n2,11,2,0\n3,13,3,1\n4,12,4,0\n' +
          '5,15,5,1\n6,14,6,0\n7,17,7,1\n8,18,8,1\n',
      ),
      KEY_ID,
    );
    const session = await api.openSession(project.id, imported.datasetId, 1);
    await api.applyCommand(session.sessionId, 'SELECT X >= 1');

    const events: ProgramEvent[] = [];
    await api.runProgram(
      session.sessionId,
      'REGRESS Y = X\nLOGISTIC ILL = X\n',
      (event) => events.push(event),
    );
    const modelRuns = events.filter((event) => event.kind === 'run').map((event) => event.run);
    expect(modelRuns.map((run) => run?.procedure)).toEqual(['regress', 'logistic']);
    expect(modelRuns[0]?.receipt.receipt_version).toBe(4);
    expect(modelRuns[0]?.receipt.dataset).toMatchObject({
      id: imported.datasetId,
      version: 1,
    });
    expect(modelRuns[0]?.command).toBe('REGRESS Y = X PVALUE=0.95');
    expect((modelRuns[0]?.result as LinearResult).coef.X).toEqual(expect.any(Number));
    expect((modelRuns[1]?.result as LogisticResult).coef.X).toEqual(expect.any(Number));

    const explanation = await api.explainRun(modelRuns[0]!.id, 'regress.coef.X');
    expect(explanation.steps[0]?.formula).toBe('method.regress_coefficient');
    expect(explanation.steps.at(-1)?.result).toBe((modelRuns[0]?.result as LinearResult).coef.X);

    const zip = await api.exportRun(modelRuns[1]!.id);
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(['analysis.R', 'data.csv', 'receipt.json']);
    expect(strFromU8(files['analysis.R']!)).toContain('glm(');
    const receipt = JSON.parse(strFromU8(files['receipt.json']!)) as { receipt_version: number };
    expect(receipt.receipt_version).toBe(4);

    const updated = csv(
      'ID,Y,X,ILL\n' +
        '1,10,1,0\n2,11,2,0\n3,13,3,1\n4,12,4,0\n' +
        '5,15,5,1\n6,14,6,0\n7,17,7,1\n8,18,8,1\n' +
        '9,19,9,1\n10,18,10,0\n',
    );
    const reimport = await api.inspectFile('model.csv', updated);
    await api.commitImport(
      reimport.sessionId,
      { datasetId: imported.datasetId },
      reimport.inspection.settings,
      true,
      () => {},
    );
    const redone = await api.rerun(modelRuns[0]!.id, 2);
    expect(redone.procedure).toBe('regress');
    expect(redone.version).toBe(2);
    expect(redone.receipt.receipt_version).toBe(2);
    expect(redone.receipt.dataset).toMatchObject({ version: 2 });
    expect((redone.result as LinearResult).coef.X).toEqual(expect.any(Number));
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

  it('set_missing_state_changes_program_freq_counts', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const imported = await importFile(
      api,
      project.id,
      'missing.csv',
      csv('ID,X\n1,0\n2,1\n3,\n4,1\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, imported.datasetId, 1);

    // The four-row fixture has X = 0 once, X = 1 twice and one missing
    // cell, so the engine's exact OFF/ON difference is a `(missing)`
    // category with count 1 (the row total stays four in both runs).
    const events: ProgramEvent[] = [];
    const result = await api.runProgram(
      session.sessionId,
      'SET MISSING=OFF END-SET\nFREQ X\nSET MISSING=ON END-SET\nFREQ X\n',
      (event) => events.push(event),
    );

    const freqRuns = events.filter((event) => event.kind === 'run').map((event) => event.run);
    expect(freqRuns).toHaveLength(2);
    const tables = freqRuns.map((run) => (run?.result as FreqResult).tables[0]);
    expect(freqRuns[0]?.options).toMatchObject({ include_missing: false });
    expect(tables[0]?.labels).toEqual(['0', '1']);
    expect(tables[0]?.categories.map((category) => category.count)).toEqual([1, 2]);
    expect(tables[0]?.total).toBe(4);
    expect(tables[0]?.missing).toBe(1);
    expect(freqRuns[1]?.options).toMatchObject({ include_missing: true });
    expect(tables[1]?.labels).toEqual(['0', '1', '(missing)']);
    expect(tables[1]?.categories.map((category) => category.count)).toEqual([1, 2, 1]);
    expect(tables[1]?.total).toBe(4);
    expect(tables[1]?.missing).toBe(1);
    expect(
      (result.state as { settings?: { include_missing?: boolean } }).settings?.include_missing,
    ).toBe(true);

    const warnings: ProgramEvent[] = [];
    await api.runProgram(session.sessionId, 'SET PERCENTS=OFF END-SET\n', (event) =>
      warnings.push(event),
    );
    expect(
      warnings.filter((event) => event.kind === 'unsupported').map((event) => event.detail),
    ).toContain('SET PERCENTS');
  });

  it('list_write_and_output_events_carry_results_and_write_form_warnings', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const imported = await importFile(
      api,
      project.id,
      'outdata.csv',
      csv('ID,X\n1,10\n2,20\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, imported.datasetId, 1);

    const events: ProgramEvent[] = [];
    await api.runProgram(
      session.sessionId,
      'DISPLAY RECIPE\nLIST ID X\nWRITE REPLACE "EPI7" outdata *\nWRITE APPEND "EPI7" outdata *\n',
      (event) => events.push(event),
    );

    expect(events.find((event) => event.kind === 'note')?.detail).toBe('DISPLAY RECIPE');
    const listEvent = events.find((event) => (event.kind as string) === 'list') as
      | (ProgramEvent & {
          list?: {
            columns: string[];
            rows: (string | null)[][];
            totalRows: number;
            shownRows: number;
          };
        })
      | undefined;
    expect(listEvent?.detail).toBe('LIST ID X');
    expect(listEvent?.list).toMatchObject({
      columns: ['ID', 'X'],
      rows: [
        ['1', '10'],
        ['2', '20'],
      ],
      totalRows: 2,
      shownRows: 2,
    });
    expect(
      events.filter((event) => event.kind === 'unsupported').map((event) => event.detail),
    ).toContain('WRITE APPEND');
    const versions = await api.listVersions(imported.datasetId);
    expect(versions.map((version) => version.version)).toEqual([1, 2]);
  });
});
