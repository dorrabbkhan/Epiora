import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from '../src/server.ts';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callTool, fx, repo, validEnvelope } from './corpus-lib.ts';

function url(p: string): string { return fileURLToPath(new URL(p, import.meta.url)); }

test('npm_bin_is_dedicated_unconditional_entrypoint', () => {
  const pkg = JSON.parse(readFileSync(path.join(repo, 'packages/epiora-mcp/package.json'), 'utf8'));
  assert.equal(pkg.bin?.['epiora-mcp'], './src/bin.ts');
  const bin = readFileSync(path.join(repo, 'packages/epiora-mcp/src/bin.ts'), 'utf8');
  assert.match(bin, /await startServer\(parseArgs\(process\.argv\.slice\(2\)\)\)/);
  assert.doesNotMatch(bin, /process\.argv\[1\]|import\.meta\.url/);
});

test('bin_rejects_unknown_argument', () => {
  const out = spawnSync(process.execPath, [path.join(repo, 'packages/epiora-mcp/src/bin.ts'), '--bogus'], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 180_000,
  });
  assert.notEqual(out.status, 0, `stdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  assert.match(out.stderr, /unknown argument --bogus/);
});

async function clientFor(opts: { allow?: string[]; allowRows?: boolean; roots?: string[] } = {}) {
  const server = createServer({ allow: opts.allow ?? [], allowRows: opts.allowRows ?? false });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0' }, { capabilities: { roots: { listChanged: true } } });
  client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: (opts.roots ?? []).map((uri) => ({ uri, name: uri })) }));
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, server };
}

test('sdk_conformance_official_client', async () => {
  const { client } = await clientFor();
  assert.equal(client.getServerVersion()?.name, 'epiora-mcp');
  const tools = await client.listTools();
  assert.ok(tools.tools.some((t) => t.name === 'run_calculator'));
  await client.close();
});

test('no_allow_no_roots_refuses_with_help', async () => {
  const { client } = await clientFor();
  const out = await client.callTool({ name: 'open_file', arguments: { path: fx('fixtures/data/oswego.csv') } });
  assert.equal(out.isError, true);
  assert.match(String((out.content as any[])[0]?.text), /path_not_allowed|--allow|root/);
  await client.close();
});

test('path_outside_allow_refused', async () => {
  const { client } = await clientFor({ allow: [fx('fixtures')] });
  const out = await client.callTool({ name: 'open_file', arguments: { path: fx('Cargo.toml') } });
  assert.equal(out.isError, true);
  assert.match(String((out.content as any[])[0]?.text), /path_not_allowed/);
  await client.close();
});

test('dotdot_and_symlink_escape_refused', async () => {
  const dir = fx('fixtures/data');
  const { client } = await clientFor({ allow: [dir] });
  const escaped = path.join(dir, '..', '..', 'Cargo.toml');
  const out = await client.callTool({ name: 'open_file', arguments: { path: escaped } });
  assert.equal(out.isError, true);
  const tmp = mkdtempSync(path.join(tmpdir(), 'epiora-link-'));
  symlinkSync(fx('Cargo.toml'), path.join(tmp, 'escape.toml'));
  const { client: linkClient } = await clientFor({ allow: [tmp] });
  const linkOut = await linkClient.callTool({ name: 'open_file', arguments: { path: path.join(tmp, 'escape.toml') } });
  assert.equal(linkOut.isError, true);
  await linkClient.close();
  await client.close();
});

test('windows_paths_with_spaces_and_unicode_allowed', async () => {
  if (process.platform !== 'win32') {
    assert.ok(true, 'Windows path spelling is exercised on the Windows CI leg');
    return;
  }
  const root = mkdtempSync(path.join(tmpdir(), 'epiora spaces ünicode-'));
  const target = path.join(root, 'oswego ünicode.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), target);
  const { client } = await clientFor({ allow: [root] });
  const out = await client.callTool({ name: 'open_file', arguments: { path: target } });
  assert.notEqual(out.isError, true);
  await client.close();
});

function uncSpelling(p: string): string {
  const normalized = path.resolve(p).replaceAll('/', '\\');
  const drive = /^([A-Za-z]):\\(.*)$/.exec(normalized);
  if (!drive) return normalized;
  return `\\\\localhost\\${drive[1]!.toUpperCase()}$\\${drive[2]}`;
}

test('unc_and_junction_outside_allow_refused', async () => {
  if (process.platform !== 'win32') {
    assert.ok(true, 'real UNC and junction cases are exercised on the Windows CI leg');
    return;
  }
  const root = mkdtempSync(path.join(tmpdir(), 'epiora-junction-'));
  const outside = mkdtempSync(path.join(tmpdir(), 'epiora-outside-'));
  const target = path.join(outside, 'oswego.csv');
  copyFileSync(fx('fixtures/data/oswego.csv'), target);
  const junction = path.join(root, 'junction');
  symlinkSync(outside, junction, 'junction');
  const { client } = await clientFor({ allow: [root] });
  const junctionOut = await client.callTool({ name: 'open_file', arguments: { path: path.join(junction, 'oswego.csv') } });
  assert.equal(junctionOut.isError, true);
  assert.match(String((junctionOut.content as any[])[0]?.text), /path_not_allowed/);
  const uncOut = await client.callTool({ name: 'open_file', arguments: { path: uncSpelling(target) } });
  assert.equal(uncOut.isError, true);
  assert.match(String((uncOut.content as any[])[0]?.text), /path_not_allowed/);
  await client.close();
});

test('client_roots_allow_file_reads', async () => {
  const file = url('../../../fixtures/data/oswego.csv');
  const root = new URL('../../../fixtures/data/', import.meta.url);
  const { client } = await clientFor({ roots: [root.href] });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const out = await client.callTool({ name: 'open_file', arguments: { path: file } });
  assert.notEqual(out.isError, true);
  await client.close();
});

test('open_file_valid_csv_creates_session', async () => {
  const file = fx('fixtures/data/oswego.csv');
  const { client } = await clientFor({ allow: [fx('fixtures/data')] });
  const env = await callTool(client, 'open_file', { path: file });
  assert.equal(env.result.datasets.length, 1);
  assert.match(env.result.datasets[0].content_hash, /^[0-9a-f]{64}$/);
  await client.close();
});

test('list_without_allow_rows_is_rows_not_allowed', async () => {
  const file = fx('fixtures/data/oswego.csv');
  const { client } = await clientFor({ allow: [fx('fixtures/data')] });
  const opened = await callTool(client, 'open_file', { path: file });
  const ds = opened.result.datasets[0];
  const out = await client.callTool({ name: 'run_commands', arguments: { session_id: opened.result.session_id, dataset_id: ds.dataset_id, commands: 'LIST' } });
  assert.equal((out as any).structuredContent.result.results[0].status, 'rows_not_allowed');
  await client.close();
});

test('freq_on_unique_id_field_needs_allow_rows', async () => {
  const file = fx('fixtures/data/oswego.csv');
  const { client } = await clientFor({ allow: [fx('fixtures/data')] });
  const opened = await callTool(client, 'open_file', { path: file });
  const ds = opened.result.datasets[0];
  const out = await client.callTool({ name: 'freq', arguments: { session_id: opened.result.session_id, dataset_id: ds.dataset_id, variables: ['Name'], stratify_by: null, include_missing: false, ci_method: 'clopper_pearson' } });
  assert.equal(out.isError, true);
  assert.match(String((out.content as any[])[0]?.text), /rows_not_allowed/);
  await client.close();
});

function filesForReceipt(receipt: any, sourcePath: string): Array<{ name: string; path: string }> {
  const dir = path.dirname(sourcePath);
  const byName = new Map<string, { name: string; path: string }>();
  for (const edge of receipt.source) {
    if (!byName.has(edge.name)) byName.set(edge.name, { name: edge.name, path: path.join(dir, edge.name) });
  }
  return [...byName.values()];
}

test('reproduce_round_trips_receipt_v5', async () => {
  const cases = [
    fx('fixtures/data/oswego.csv'),
    fx('fixtures/legacy/samples/ei7/EColi/EColi.prj'),
    fx('fixtures/legacy/samples/ei7/Sample/Sample.mdb'),
    fx('fixtures/legacy/samples/ei7/Sample/SampleDB.db'),
  ];
  for (const sourcePath of cases) {
    const { client } = await clientFor({ allow: [path.dirname(sourcePath)], allowRows: true });
    const opened = await callTool(client, 'open_file', { path: sourcePath });
    validEnvelope('open_file', opened);
    const ds = opened.result.datasets[0];
    const described = await callTool(client, 'describe_dataset', { session_id: opened.result.session_id, dataset_id: ds.dataset_id });
    const variable = described.result.fields[0].name;
    const run = await callTool(client, 'freq', {
      session_id: opened.result.session_id, dataset_id: ds.dataset_id,
      variables: [variable], stratify_by: null, include_missing: false, ci_method: 'clopper_pearson',
    });
    const files = filesForReceipt(run.receipt, sourcePath);
    const rep = await callTool(client, 'reproduce', { result: run.result, receipt: run.receipt, files });
    validEnvelope('reproduce', rep);
    assert.equal(rep.result.status, 'match', sourcePath);
    assert.equal(rep.result.receipt_sha256, run.receipt.receipt_sha256);
    await client.close();
  }
});

test('reproduce_rejects_unmatched_extra_files', async () => {
  const file = fx('fixtures/data/oswego.csv');
  const extra = fx('fixtures/import/utf8_comma/input.csv');
  const { client } = await clientFor({ allow: [fx('fixtures')], allowRows: true });
  const opened = await callTool(client, 'open_file', { path: file });
  const ds = opened.result.datasets[0];
  const run = await callTool(client, 'freq', { session_id: opened.result.session_id, dataset_id: ds.dataset_id, variables: ['SEX'], stratify_by: null, include_missing: false, ci_method: 'clopper_pearson' });
  const out = await client.callTool({ name: 'reproduce', arguments: { result: run.result, receipt: run.receipt, files: [{ name: 'oswego.csv', path: file }, { name: 'input.csv', path: extra }] } });
  assert.equal(out.isError, true);
  assert.match(String((out.content as any[])[0]?.text), /receipt_mismatch.*unmatched file/);
  await client.close();
});
