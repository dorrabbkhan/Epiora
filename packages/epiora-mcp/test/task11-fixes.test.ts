import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callTool, clientFor, eng, fx } from './corpus-lib.ts';
import { explainCalculator } from '../../epiora-tools/src/analysis.ts';

test('run_commands_keeps_may_differ_after_unsupported_command', async () => {
  const { client } = await clientFor({ allow: [fx('fixtures/data')], allowRows: true });
  const opened = await callTool(client, 'open_file', { path: fx('fixtures/data/oswego.csv') });
  const ds = opened.result.datasets[0];
  const env = await callTool(client, 'run_commands', {
    session_id: opened.result.session_id,
    dataset_id: ds.dataset_id,
    commands: 'FREQ SEX\nDEFINE x\nFREQ SEX\n',
  });
  const rows = env.result.results;
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].may_differ, false);
  assert.equal(rows[1].status, 'unsupported');
  assert.equal(rows[2].status, 'ok');
  assert.equal(rows[2].may_differ, true);
  await client.close();
});

test('runpgm_runs_saved_program_from_opened_project', async () => {
  const source = fx('fixtures/legacy/samples/ei3/Asthma Final.mdb');
  const { client } = await clientFor({ allow: [path.dirname(source)], allowRows: true });
  const opened = await callTool(client, 'open_file', { path: source });
  const ds = opened.result.datasets[0];
  const env = await callTool(client, 'run_commands', {
    session_id: opened.result.session_id,
    dataset_id: ds.dataset_id,
    commands: 'RUNPGM Freq4Schools\n',
  });
  assert.equal(env.result.unsupported.some((u: { command?: string }) => u.command?.includes('RUNPGM Freq4Schools')), false);
  assert.ok(env.result.results.some((r: any) => r.status === 'ok' && String(r.command).includes('RUNPGM Freq4Schools')));
  assert.ok(env.result.results.some((r: any) => r.status === 'ok' && r.command === 'FREQ'));
  await client.close();
});

test('multi_database_project_picks_same_file_as_app', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-multidb-'));
  writeFileSync(path.join(dir, 'unmatched.prj'), '<Project name="NoMatchingDatabase"><CollectedData><Database connectionString="encrypted" /></CollectedData></Project>');
  writeFileSync(path.join(dir, 'aaa.mdb'), new Uint8Array([1, 2, 3, 4]));
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'zrecognised.mdb'));
  const { client } = await clientFor({ allow: [dir], allowRows: true });
  const opened = await callTool(client, 'open_file', { path: path.join(dir, 'unmatched.prj') });
  const names = opened.result.source.map((s: { name: string }) => s.name);
  assert.ok(names.includes('zrecognised.mdb'));
  assert.equal(names.includes('aaa.mdb'), false);
  assert.equal(opened.result.import_report.kind, 'legacy_project');
  await client.close();
});

test('ambiguous_multi_database_project_is_typed_error', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-multidb-ambiguous-'));
  writeFileSync(path.join(dir, 'unmatched.prj'), '<Project name="NoMatchingDatabase"><CollectedData><Database connectionString="encrypted" /></CollectedData></Project>');
  copyFileSync(fx('fixtures/legacy/samples/ei3/Asthma Final.mdb'), path.join(dir, 'alpha.mdb'));
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'zeta.mdb'));
  const { client } = await clientFor({ allow: [dir], allowRows: true });
  const out = await client.callTool({ name: 'open_file', arguments: { path: path.join(dir, 'unmatched.prj') } });
  assert.equal(out.isError, true);
  const text = String((out.content as any[])[0]?.text);
  assert.match(text, /^legacy_database_ambiguous: /);
  assert.ok(text.includes('alpha.mdb'), text);
  assert.ok(text.includes('zeta.mdb'), text);
  await client.close();
});

function caseInputs(id: string): Array<{ file: string; inputs: Record<string, unknown> }> {
  if (id === 'random_numbers') {
    return [{ file: 'golden/random_numbers.json', inputs: { lower: 1, upper: 20, count: 5, seed: 7 } }];
  }
  const dir = fx('fixtures/calc', id);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((file) => ({
    file,
    inputs: JSON.parse(readFileSync(path.join(dir, file), 'utf8')).inputs,
  }));
}

test('calculator_explain_covers_array_statistics', () => {
  const ctx = { timestamp: '2026-10-30T12:00:00Z', project: null, working_view: null };
  const covered: string[] = [];
  for (const calc of eng.core.calcRegistry() as Array<{ id: string }>) {
    for (const row of caseInputs(calc.id)) {
      const out = eng.core.calcRun(calc.id, row.inputs, ctx);
      const wild = (out.receipt.validation ?? []).filter((v: any) => String(v.statistic).includes('[]'));
      if (wild.length === 0) continue;
      covered.push(calc.id);
      for (const entry of wild) {
        const receipt = { ...out.receipt, validation: [entry] };
        const text = explainCalculator(eng, calc.id, row.inputs, receipt);
        assert.notEqual(text, '', `${calc.id}: ${entry.statistic}`);
      }
      break;
    }
  }
  assert.ok(covered.includes('dose_response'), 'dose-response array statistics are covered');
  assert.ok(covered.includes('screening'), 'screening array statistics are covered');
});
