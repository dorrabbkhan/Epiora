import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  CTX, callTool, clientFor, eng, expectedCorpusCount, fx, importCaseDirs, legacyProjects,
  modelFixtureFiles, runCorpus, runImportCorpus, runLegacyCorpus, validEnvelope,
} from './corpus-lib.ts';
import { SessionStore } from '@epiora-placeholder/tools';

test('tool_result_equals_engine_bytes', async () => {
  const corpus = await runCorpus();
  assert.equal(corpus.total, expectedCorpusCount(), `corpus visits ${corpus.total} of ${expectedCorpusCount()} cases`);
  assert.equal(corpus.modelFiles.length, modelFixtureFiles().length, 'every fixtures/model file was visited');
  assert.deepEqual(corpus.modelFiles, modelFixtureFiles());
});

test('node_import_hash_equals_app_import_hash', async () => {
  const { client } = await clientFor({ allow: [fx('fixtures')], allowRows: true });
  const imports = await runImportCorpus(client);
  const legacy = await runLegacyCorpus(client);
  assert.ok(imports >= importCaseDirs().length, `${imports} < import corpus size`);
  assert.ok(legacy >= legacyProjects().length, `${legacy} < legacy golden count`);
  await client.close();
});

test('no_network_calls', () => {
  const child = fx('packages/epiora-mcp/test/network-block.mjs');
  const out = spawnSync(process.execPath, ['--import', pathToFileURL(child).href, 'packages/epiora-mcp/test/network-corpus.ts'], {
    cwd: fx('.'), encoding: 'utf8', timeout: 180_000,
  });
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.match(`${out.stdout}\n${out.stderr}`, /network corpus cases [1-9][0-9]*/);
});

test('r_script_present_where_contract_says', async () => {
  const { client } = await clientFor({ allow: [fx('fixtures/data')], allowRows: true });
  for (const c of eng.core.calcRegistry()) {
    const inputs = c.id === 'random_numbers'
      ? { lower: 1, upper: 20, count: 5, seed: 7 }
      : JSON.parse(readFileSync(fx('fixtures/calc', c.id, readdirSync(fx('fixtures/calc', c.id)).filter((f) => f.endsWith('.json')).sort()[0]!), 'utf8')).inputs;
    const env = await callTool(client, 'run_calculator', { id: c.id, inputs });
    if (c.id === 'random_numbers') assert.equal(env.r_script, undefined);
    else assert.equal(typeof env.r_script, 'string', c.id);
  }
  const opened = await callTool(client, 'open_file', { path: fx('fixtures/data/oswego.csv') });
  const ds = opened.result.datasets[0];
  const shared = { session_id: opened.result.session_id, dataset_id: ds.dataset_id };
  const freq = await callTool(client, 'freq', { ...shared, variables: ['SEX'], stratify_by: null, include_missing: false, ci_method: 'clopper_pearson' });
  const tables = await callTool(client, 'tables', { ...shared, exposure: { name: 'VANILLA', levels: null }, outcome: { name: 'ILL', levels: null }, stratify_by: [], include_missing: false });
  const means = await callTool(client, 'means', { ...shared, variable: 'AGE', group_by: 'ILL', include_missing: false });
  for (const [name, env] of [['freq', freq], ['tables', tables], ['means', means]] as const) {
    assert.equal(typeof env.r_script, 'string', `${name} r_script`);
  }
  await client.close();
});

test('outputs_validate_against_task10_schemas', async () => {
  const sessions = new SessionStore();
  const tmp = mkdtempSync(path.join(tmpdir(), 'epiora-write-'));
  const { client } = await clientFor({ allow: [fx('fixtures/data'), tmp], allowRows: true, sessions });
  validEnvelope('list_calculators', await callTool(client, 'list_calculators', {}));
  validEnvelope('which_calculator', await callTool(client, 'which_calculator', { answers: [] }));
  const describedCalc = await callTool(client, 'describe_calculator', { id: 'proportion' });
  validEnvelope('describe_calculator', describedCalc);
  assert.ok(describedCalc.result.assumptions.length > 0, 'describe_calculator assumptions are filled');
  assert.ok(describedCalc.result.references.length > 0, 'describe_calculator references are filled');
  for (const c of eng.core.calcRegistry()) {
    const row = await callTool(client, 'describe_calculator', { id: c.id });
    validEnvelope('describe_calculator', row);
    assert.ok(row.result.assumptions.length > 0, `${c.id}: assumptions`);
    assert.ok(row.result.references.length > 0, `${c.id}: references`);
  }

  const file = fx('fixtures/data/oswego.csv');
  const opened = await callTool(client, 'open_file', { path: file });
  validEnvelope('open_file', opened);
  const ds = opened.result.datasets[0];
  validEnvelope('list_datasets', await callTool(client, 'list_datasets', { session_id: opened.result.session_id }));
  const described = await callTool(client, 'describe_dataset', { session_id: opened.result.session_id, dataset_id: ds.dataset_id });
  validEnvelope('describe_dataset', described);
  for (const field of described.result.fields) {
    assert.ok(!('legacyType' in field) && !('legacyName' in field) && !('labelSet' in field), 'camelCase legacy metadata leaked');
  }
  const freqInput = { session_id: opened.result.session_id, dataset_id: ds.dataset_id, variables: ['SEX'], stratify_by: null, include_missing: false, ci_method: 'clopper_pearson' };
  const freq = await callTool(client, 'freq', freqInput);
  validEnvelope('freq', freq);
  assert.equal(typeof freq.r_script, 'string');
  validEnvelope('export_r', await callTool(client, 'export_r', { receipt: freq.receipt, session_id: opened.result.session_id, dataset_id: ds.dataset_id }));
  validEnvelope('run_commands', await callTool(client, 'run_commands', { session_id: opened.result.session_id, dataset_id: ds.dataset_id, commands: 'LIST' }));
  const write = await callTool(client, 'write_dataset', { session_id: opened.result.session_id, dataset_id: ds.dataset_id, path: path.join(tmp, 'out.csv') });
  validEnvelope('write_dataset', write);
  const repro = await callTool(client, 'reproduce', { result: freq.result, receipt: freq.receipt, files: [{ name: 'oswego.csv', path: file }] });
  validEnvelope('reproduce', repro);
  await client.close();
});
