import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allTools, canonicalJson } from '../src/index.ts';
import { AccessPolicy } from '../src/access.ts';
import { engines } from '../src/engines.ts';
import { SessionStore } from '../src/session.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fx = (...parts: string[]) => path.join(repo, ...parts);

function tool(name: string): any {
  const found = allTools().find((candidate) => candidate.name === name);
  assert.ok(found, `tool ${name} is not registered`);
  return found;
}

test('run_commands_executes_regress_and_logistic', async () => {
  const eng = engines();
  const ctx = {
    engines: eng,
    sessions: new SessionStore(),
    access: new AccessPolicy([fx('fixtures/data')]),
    allowRows: true,
  };
  const opened = await tool('open_file').handler({ path: fx('fixtures/data/oswego.csv') }, ctx);
  const dataset = opened.result.datasets[0];
  const env = await tool('run_commands').handler({
    session_id: opened.result.session_id,
    dataset_id: dataset.dataset_id,
    commands: 'REGRESS AGE = SEX\nLOGISTIC ILL = AGE\n',
  }, ctx);

  assert.deepEqual(env.result.results.map((row: any) => row.status), ['ok', 'ok']);
  assert.deepEqual(env.result.unsupported, []);
  const entry = ctx.sessions.dataset(opened.result.session_id, dataset.dataset_id);
  const specs = [
    { dependent: 'AGE', terms: [{ Var: 'SEX' }], weight: null, intercept: true, conf: 0.95 },
    { dependent: 'ILL', terms: [{ Var: 'AGE' }], weight: null, intercept: true, conf: 0.95 },
  ];
  for (const [index, procedure] of ['regress', 'logistic'].entries()) {
    const row = env.result.results[index];
    assert.equal(row.may_differ, false);
    assert.equal(row.output.receipt.receipt_version, 5);
    assert.equal(row.output.receipt.procedure, procedure);
    const engineCtx = JSON.stringify({
      timestamp: '2026-10-30T12:00:00Z',
      project: null,
      working_view: null,
      dataset: { id: entry.datasetId, version: entry.version },
    });
    const direct = JSON.parse(eng.model[procedure](entry.sourceSnapshot, JSON.stringify(specs[index]), engineCtx));
    assert.equal(canonicalJson(row.output.result), canonicalJson(direct.result), procedure);
  }
});
