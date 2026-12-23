import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccessPolicy, canonicalJson, engines, SessionStore, toolsFor } from '@epiora/tools';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repo, 'packages/epiora-cli/src/bin.ts');
const fx = (...parts: string[]) => path.join(repo, ...parts);
const proportionInputs = [
  ['numerator', '30'],
  ['denominator', '100'],
  ['conf_level', '95'],
  ['multiplier', '100'],
  ['population_size', '500'],
  ['compare_with', '35'],
] as const;
const calcArgs = ['calc', 'proportion', ...proportionInputs.flatMap(([k, v]) => ['--in', `${k}=${v}`])];

test('npm_bin_is_dedicated_unconditional_entrypoint', () => {
  const pkg = JSON.parse(readFileSync(path.join(repo, 'packages/epiora-cli/package.json'), 'utf8'));
  assert.equal(pkg.bin?.epiora, './src/bin.ts');
  const bin = readFileSync(path.join(repo, 'packages/epiora-cli/src/bin.ts'), 'utf8');
  assert.match(bin, /process\.exitCode\s*=\s*await main\(\)/);
  assert.doesNotMatch(bin, /process\.argv\[1\]|import\.meta\.url/);
});

test('bin_without_args_prints_usage', () => {
  const out = spawnSync(process.execPath, [path.join(repo, 'packages/epiora-cli/src/bin.ts')], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 180_000,
  });
  assert.equal(out.status, 2, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.match(out.stderr, /usage: epiora/);
});

function runCli(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 180_000,
  });
}

function cliTool(name: string): any {
  const tool = toolsFor('cli').find((t) => t.name === name);
  assert.ok(tool, `tool ${name} is not exposed to the CLI`);
  return tool;
}

function toolContext(allow: string[]) {
  return { engines: engines(), sessions: new SessionStore(), access: new AccessPolicy(allow), allowRows: true };
}

function parseSuccessful(stdout: string, stderr: string): any {
  assert.equal(stderr, '');
  return JSON.parse(stdout);
}

async function freqEnvelope(dir: string): Promise<{ envelope: any; dataPath: string }> {
  const dataPath = path.join(dir, 'oswego.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), dataPath);
  const ctx = toolContext([dir]);
  const opened = await cliTool('open_file').handler({ path: dataPath }, ctx);
  const ds = opened.result.datasets[0];
  const envelope = await cliTool('freq').handler({
    session_id: opened.result.session_id,
    dataset_id: ds.dataset_id,
    variables: ['SEX'],
    stratify_by: null,
    include_missing: false,
    ci_method: 'clopper_pearson',
  }, ctx);
  return { envelope, dataPath };
}

function reproduceDocument(envelope: any, dataPath: string): any {
  return {
    result: envelope.result,
    receipt: envelope.receipt,
    files: [{ name: 'oswego.csv', path: dataPath }],
  };
}

function mutateFirstNumber(value: any): boolean {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (typeof value[i] === 'number') {
        value[i] += 1;
        return true;
      }
      if (mutateFirstNumber(value[i])) return true;
    }
    return false;
  }
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (typeof value[key] === 'number') {
        value[key] += 1;
        return true;
      }
      if (mutateFirstNumber(value[key])) return true;
    }
  }
  return false;
}

test('calc_json_equals_tool_result', async () => {
  const out = runCli(calcArgs);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  const actual = parseSuccessful(out.stdout, out.stderr);

  const direct = await cliTool('run_calculator').handler({
    id: 'proportion',
    inputs: Object.fromEntries(proportionInputs.map(([k, v]) => [k, Number(v)])),
  }, toolContext([]));
  assert.equal(canonicalJson(actual.result), canonicalJson(direct.result));
  assert.equal(actual.explain, direct.explain);
  assert.deepEqual(actual.validation, direct.validation);
  assert.deepEqual(actual.notes, direct.notes);
  const stableReceipt = (receipt: any) => {
    const { timestamp: _timestamp, receipt_sha256: _hash, ...stable } = receipt;
    return stable;
  };
  assert.deepEqual(stableReceipt(actual.receipt), stableReceipt(direct.receipt));
  assert.equal(typeof actual.receipt.receipt_sha256, 'string');
  assert.equal(typeof actual.r_script, 'string');
});

test('run_pgm_on_mdb_lists_unsupported_commands', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-pgm-'));
  const program = path.join(dir, 'unsupported.pgm');
  writeFileSync(program, 'COXPH ILL = AGE\n');
  const out = runCli(['run', program, '--data', fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb')]);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  const env = parseSuccessful(out.stdout, out.stderr);
  assert.ok(env.result.results.some((row: any) => row.status === 'unsupported' && /COXPH/.test(row.command)));
  assert.ok(env.result.unsupported.some((row: any) => /COXPH/.test(row.command)));
});

test('run_pgm_executes_regress_and_logistic', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-regression-'));
  const program = path.join(dir, 'regression.pgm');
  writeFileSync(program, 'REGRESS AGE = SEX\nLOGISTIC ILL = AGE\n');
  const out = runCli(['run', program, '--data', fx('fixtures/data/oswego.csv')]);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  const env = parseSuccessful(out.stdout, out.stderr);
  assert.deepEqual(env.result.results.map((row: any) => row.status), ['ok', 'ok']);
  assert.deepEqual(env.result.results.map((row: any) => row.output.receipt.procedure), ['regress', 'logistic']);
  assert.ok(env.result.results.every((row: any) => row.output.receipt.receipt_version === 5));
});

test('reproduce_mismatch_exits_3', async () => {
  const smoke = runCli(calcArgs);
  assert.equal(smoke.status, 0, `stdout:\n${smoke.stdout}\nstderr:\n${smoke.stderr}`);
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-reproduce-'));
  const { envelope, dataPath } = await freqEnvelope(dir);
  const document = reproduceDocument(envelope, dataPath);
  const matchFile = path.join(dir, 'match.receipt.json');
  writeFileSync(matchFile, JSON.stringify(document));
  const match = runCli(['reproduce', matchFile]);
  assert.equal(match.status, 0, `stdout:\n${match.stdout}\nstderr:\n${match.stderr}`);

  const mismatched = structuredClone(document);
  assert.equal(mutateFirstNumber(mismatched.result), true);
  const mismatchFile = path.join(dir, 'mismatch.receipt.json');
  writeFileSync(mismatchFile, JSON.stringify(mismatched));
  const out = runCli(['reproduce', mismatchFile]);
  assert.equal(out.status, 3, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.equal(out.stdout, '');
  assert.match(out.stderr, /receipt_mismatch/);
});

test('text_format_never_in_json_mode', () => {
  const json = runCli(calcArgs);
  assert.equal(json.status, 0, `stdout:\n${json.stdout}\nstderr:\n${json.stderr}`);
  const parsed = parseSuccessful(json.stdout, json.stderr);
  assert.equal(typeof parsed.result, 'object');

  const text = runCli([...calcArgs, '--format', 'text']);
  assert.equal(text.status, 0, `stdout:\n${text.stdout}\nstderr:\n${text.stderr}`);
  assert.throws(() => JSON.parse(text.stdout), SyntaxError);
  assert.match(text.stdout, /estimate/i);
  assert.match(text.stdout, /result/i);
  assert.notEqual(text.stdout, json.stdout);
});

test('exit_codes_by_error_class', async () => {
  const ok = runCli(calcArgs);
  assert.equal(ok.status, 0, `stdout:\n${ok.stdout}\nstderr:\n${ok.stderr}`);

  const usage = runCli([]);
  assert.equal(usage.status, 2, `stdout:\n${usage.stdout}\nstderr:\n${usage.stderr}`);
  assert.match(usage.stderr, /usage/i);

  const engine = runCli(['calc', 'not_a_calculator', '--in', 'x=1']);
  assert.equal(engine.status, 1, `stdout:\n${engine.stdout}\nstderr:\n${engine.stderr}`);
  assert.match(engine.stderr, /calc_unknown/);

  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-exits-'));
  const { envelope, dataPath } = await freqEnvelope(dir);
  const mismatched = reproduceDocument(envelope, dataPath);
  assert.equal(mutateFirstNumber(mismatched.result), true);
  const mismatchFile = path.join(dir, 'mismatch.receipt.json');
  writeFileSync(mismatchFile, JSON.stringify(mismatched));
  const mismatch = runCli(['reproduce', mismatchFile]);
  assert.equal(mismatch.status, 3, `stdout:\n${mismatch.stdout}\nstderr:\n${mismatch.stderr}`);

  const receiptDir = path.join(dir, 'receipts');
  mkdirSync(receiptDir);
  const outsideReceipt = path.join(receiptDir, 'outside.receipt.json');
  writeFileSync(outsideReceipt, JSON.stringify(reproduceDocument(envelope, dataPath)));
  const pathOut = runCli(['reproduce', outsideReceipt]);
  assert.equal(pathOut.status, 4, `stdout:\n${pathOut.stdout}\nstderr:\n${pathOut.stderr}`);
  assert.match(pathOut.stderr, /path_not_allowed/);
});
