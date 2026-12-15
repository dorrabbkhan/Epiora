import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccessPolicy, engines, SessionStore, toolsFor } from '@epiora-placeholder/tools';
import { cliContext } from '../src/main.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repo, 'packages/epiora-cli/src/main.ts');
const fx = (...parts: string[]) => path.join(repo, ...parts);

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

function folderContext(allow: string[]) {
  return { engines: engines(), sessions: new SessionStore(), access: new AccessPolicy(allow), allowRows: true };
}

function escapeLink(targetFile: string, linkPath: string): 'symlink' | 'junction' | 'copy' {
  try {
    symlinkSync(targetFile, linkPath);
    return 'symlink';
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    try {
      symlinkSync(path.dirname(targetFile), linkPath, 'junction');
      return 'junction';
    } catch {
      copyFileSync(targetFile, linkPath);
      return 'copy';
    }
  }
}

async function receiptDocument(dataPath: string): Promise<{ document: any; core: any }> {
  const ctx = cliContext([dataPath], true);
  const opened = await cliTool('open_file').handler({ path: dataPath }, ctx);
  const dataset = opened.result.datasets[0];
  const envelope = await cliTool('freq').handler({
    session_id: opened.result.session_id,
    dataset_id: dataset.dataset_id,
    variables: ['SEX'],
    stratify_by: null,
    include_missing: false,
    ci_method: 'clopper_pearson',
  }, ctx);
  return {
    document: { result: envelope.result, receipt: envelope.receipt },
    core: ctx.engines.core,
  };
}

function resealedWithSourceName(document: any, core: any, name: string): any {
  const receipt = structuredClone(document.receipt);
  for (const edge of receipt.source) edge.name = name;
  receipt.receipt_sha256 = core.receiptV5Sha256(receipt);
  return receipt;
}

function assertPathNotAllowed(out: ReturnType<typeof runCli>): void {
  assert.equal(out.status, 4, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.equal(out.stdout, '');
  assert.match(out.stderr, /path_not_allowed/);
}

test('unrelated_sibling_file_is_path_not_allowed', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-sibling-'));
  const first = path.join(dir, 'a.csv');
  const second = path.join(dir, 'b.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), first);
  copyFileSync(fx('fixtures/data/oswego.csv'), second);

  const ctx = cliContext([first], true);
  const opened = await cliTool('open_file').handler({ path: first }, ctx);
  assert.equal(opened.result.datasets.length, 1);
  await assert.rejects(
    cliTool('open_file').handler({ path: second }, ctx),
    (error: unknown) => (error as { code?: unknown })?.code === 'path_not_allowed',
  );

  const out = runCli(['open', first]);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
});

test('symlinked_program_outside_allowed_set_exits_4', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-links-'));
  const outside = path.join(dir, 'outside');
  mkdirSync(outside);
  const programTarget = path.join(outside, 'real.pgm');
  writeFileSync(programTarget, 'REGRESS X = Y\n');
  const data = path.join(dir, 'data.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), data);
  const programLink = path.join(dir, 'linked.pgm');
  const programLinkKind = escapeLink(programTarget, programLink);

  const programOut = runCli(['run', programLink, '--data', data]);
  if (programLinkKind === 'copy') {
    assert.equal(programOut.status, 0, 'the copied control file is itself the exact command-line file');
  } else {
    assertPathNotAllowed(programOut);
  }

  const generation = path.join(dir, 'generation');
  mkdirSync(generation);
  const originalSource = path.join(generation, 'x.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), originalSource);
  const { document } = await receiptDocument(originalSource);
  const receiptDir = path.join(dir, 'receipt');
  mkdirSync(receiptDir);
  const sourceLink = path.join(receiptDir, 'x.csv');
  const sourceLinkKind = escapeLink(originalSource, sourceLink);
  const receiptFile = path.join(receiptDir, 'receipt.json');
  writeFileSync(receiptFile, JSON.stringify(document));

  const receiptOut = runCli(['reproduce', receiptFile]);
  if (sourceLinkKind === 'copy') {
    assert.equal(receiptOut.status, 0, 'the copied control file is itself the exact receipt-side file');
  } else {
    assertPathNotAllowed(receiptOut);
  }
});

test('reproduce_reads_sources_beside_receipt_only', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-receipt-side-'));
  const generation = path.join(dir, 'generation');
  mkdirSync(generation);
  const originalSource = path.join(generation, 'x.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), originalSource);
  const { document, core } = await receiptDocument(originalSource);
  const validDir = path.join(dir, 'valid');
  mkdirSync(validDir);
  copyFileSync(originalSource, path.join(validDir, 'x.csv'));
  const validReceipt = path.join(validDir, 'receipt.json');
  writeFileSync(validReceipt, JSON.stringify(document));
  const valid = runCli(['reproduce', validReceipt]);
  assert.equal(valid.status, 0, `stdout:\n${valid.stdout}\nstderr:\n${valid.stderr}`);
  assert.equal(valid.stderr, '');

  for (const [index, badName] of ['sub/x.csv', '../x.csv'].entries()) {
    const receiptDir = path.join(dir, `case-${index}`);
    mkdirSync(receiptDir);
    if (badName === '../x.csv') {
      copyFileSync(originalSource, path.join(dir, 'x.csv'));
    } else {
      mkdirSync(path.join(receiptDir, 'sub'));
      copyFileSync(originalSource, path.join(receiptDir, 'sub', 'x.csv'));
    }
    const receipt = resealedWithSourceName(document, core, badName);
    const receiptFile = path.join(receiptDir, 'receipt.json');
    writeFileSync(receiptFile, JSON.stringify({ result: document.result, receipt }));

    assertPathNotAllowed(runCli(['reproduce', receiptFile]));
  }

  const explicitDir = path.join(dir, 'explicit-subfolder');
  mkdirSync(path.join(explicitDir, 'sub'), { recursive: true });
  copyFileSync(originalSource, path.join(explicitDir, 'sub', 'x.csv'));
  const explicitReceipt = path.join(explicitDir, 'receipt.json');
  writeFileSync(explicitReceipt, JSON.stringify({
    result: document.result,
    receipt: document.receipt,
    files: [{ name: 'x.csv', path: path.join('sub', 'x.csv') }],
  }));
  assertPathNotAllowed(runCli(['reproduce', explicitReceipt]));
});

test('prj_companion_database_allowed', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-prj-'));
  const project = path.join(dir, 'p.prj');
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.prj'), project);
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'Sample.mdb'));
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'SampleDB.db'));

  const out = runCli(['open', project]);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.equal(out.stderr, '');
  const envelope = JSON.parse(out.stdout);
  assert.ok(envelope.result.datasets.length > 0);
  const names = envelope.result.source.map((row: any) => row.name);
  assert.ok(names.includes('Sample.mdb'));
  assert.ok(!names.includes('SampleDB.db'));
});

test('run_data_prj_reads_named_companion_database', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-run-prj-'));
  const project = path.join(dir, 'Sample.prj');
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.prj'), project);
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'Sample.mdb'));
  const program = path.join(dir, 'list.pgm');
  writeFileSync(program, 'LIST\n');

  const out = runCli(['run', program, '--data', project, '--allow-rows']);
  assert.equal(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.equal(out.stderr, '');
  const envelope = JSON.parse(out.stdout);
  assert.ok(envelope.result.results.some((row: any) => row.status === 'ok'));
});

test('denied_prj_database_is_refused_not_substituted', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'epiora-cli-denied-prj-'));
  const dir = path.join(root, 'allowed');
  const outside = path.join(root, 'outside');
  mkdirSync(dir);
  mkdirSync(outside);
  const project = path.join(dir, 'p.prj');
  writeFileSync(project, '<Project name="p"><CollectedData><Database connectionString="encrypted" /></CollectedData></Project>');
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), path.join(dir, 'other.mdb'));
  const target = path.join(outside, 'real.mdb');
  copyFileSync(fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'), target);
  symlinkSync(target, path.join(dir, 'p.mdb'));

  let opened: any;
  let denied: unknown;
  try {
    opened = await cliTool('open_file').handler({ path: project }, folderContext([dir]));
  } catch (error) {
    denied = error;
  }
  const sourceNames = opened?.result?.source?.map((row: any) => row.name) ?? [];
  assert.equal(sourceNames.includes('other.mdb'), false, 'other.mdb must never be opened as a substitute');
  assert.equal((denied as { code?: unknown })?.code, 'path_not_allowed');

  assertPathNotAllowed(runCli(['open', project]));
});
