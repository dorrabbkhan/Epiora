// Working-view R export integration (v1.1 Task 20, spec §8.3): a
// stored receipt-v4 run exports the replayed materialized view, not
// its source table, and carries the recipe as comments.

import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProgramEvent } from './api';
import { csv, importFile, KEY_ID, spawn, terminateAndCleanSpawned } from './integration-helpers';

afterEach(terminateAndCleanSpawned);

describe('working-view R export', () => {
  it('exports_the_materialized_view_and_recipe', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('p');
    const imported = await importFile(
      api,
      project.id,
      'first.csv',
      csv('ID,AGE,ILL,VANILLA\n1,20,1,1\n2,50,1,0\n3,30,0,1\n'),
      KEY_ID,
    );
    const session = await api.openSession(project.id, imported.datasetId, 1);
    const events: ProgramEvent[] = [];
    await api.runProgram(
      session.sessionId,
      'RECODE AGE TO AGEGRP\nLOVALUE - 30 = 0\n41 - HIVALUE = 1\nEND\nSELECT ILL = 1\nFREQ AGEGRP\n',
      (event) => events.push(event),
    );
    const run = events.find((event) => event.kind === 'run')?.run;
    expect(run?.receipt.receipt_version).toBe(4);

    const zip = await api.exportRun(run!.id);
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(['analysis.R', 'data.csv', 'receipt.json']);
    expect(strFromU8(files['data.csv']!)).toBe(
      'ID,AGE,ILL,VANILLA,AGEGRP\n1,20,1,1,0\n2,50,1,0,1\n',
    );
    const script = strFromU8(files['analysis.R']!);
    expect(script).toContain('# Recipe (Epi Info commands, not executed by this script):');
    expect(script).toContain('# RECODE AGE TO AGEGRP');
    expect(script).toContain('# SELECT (ILL = 1)');
  });
});
