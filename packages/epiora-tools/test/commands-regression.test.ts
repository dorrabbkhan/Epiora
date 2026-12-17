import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allTools } from '../src/index.ts';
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

test('run_commands_reports_regress_and_logistic_as_unsupported', async () => {
  const ctx = {
    engines: engines(),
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

  assert.deepEqual(env.result.results.map((row: any) => row.status), ['unsupported', 'unsupported']);
  assert.match(env.result.results[0].command, /^REGRESS AGE = SEX/);
  assert.match(env.result.results[1].command, /^LOGISTIC ILL = AGE/);
  assert.deepEqual(env.result.unsupported.map((row: any) => row.command), [
    env.result.results[0].command,
    env.result.results[1].command,
  ]);
  assert.deepEqual(env.result.unsupported.map((row: any) => row.target_version), ['1.2', '1.2']);
  assert.ok(env.result.unsupported.every((row: any) => /regression tools/.test(row.message)));
});
