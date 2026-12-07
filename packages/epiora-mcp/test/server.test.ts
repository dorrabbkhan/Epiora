import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from '../src/server.ts';
import { canonicalJson, engines } from '@epiora-placeholder/tools';
import { mkdtempSync, symlinkSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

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
  const out = await client.callTool({ name: 'open_file', arguments: { path: 'fixtures/data/oswego.csv' } });
  assert.equal(out.isError, true);
  assert.match(String((out.content as any[])[0]?.text), /path_not_allowed|--allow|root/);
  await client.close();
});

async function openOswego(client: Client) {
  const path = new URL('../../../fixtures/data/oswego.csv', import.meta.url).pathname;
  const dir = new URL('../../../fixtures/data/', import.meta.url).pathname;
  void dir;
  return client.callTool({ name: 'open_file', arguments: { path } });
}
test('path_outside_allow_refused', async () => {
  const dir = new URL('../../../fixtures/', import.meta.url).pathname;
  const { client } = await clientFor({ allow: [dir] });
  const outside = new URL('../../../Cargo.toml', import.meta.url).pathname;
  const out = await client.callTool({ name: 'open_file', arguments: { path: outside } });
  assert.equal(out.isError, true); assert.match(String((out.content as any[])[0]?.text), /path_not_allowed/); await client.close();
});
test('dotdot_and_symlink_escape_refused', async () => {
  const dir = new URL('../../../fixtures/data/', import.meta.url).pathname;
  const { client } = await clientFor({ allow: [dir] });
  const escaped = `${dir}/../../Cargo.toml`;
  const out = await client.callTool({ name: 'open_file', arguments: { path: escaped } });
  assert.equal(out.isError, true);
  const realOutside = new URL('../../../Cargo.toml', import.meta.url).pathname;
  const tmp = mkdtempSync(path.join(tmpdir(), 'epiora-link-'));
  symlinkSync(realOutside, path.join(tmp, 'escape.toml'));
  const { client: linkClient } = await clientFor({ allow: [tmp] });
  const linkOut = await linkClient.callTool({ name: 'open_file', arguments: { path: path.join(tmp, 'escape.toml') } });
  assert.equal(linkOut.isError, true); await linkClient.close(); await client.close();
});
test('windows_paths_with_spaces_and_unicode_allowed', { skip: process.platform !== 'win32' }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'epiora spaces ünicode-'));
  const target = path.join(root, 'oswego ünicode.csv');
  copyFileSync(new URL('../../../fixtures/data/oswego.csv', import.meta.url).pathname, target);
  const { client } = await clientFor({ allow: [root] });
  const out = await client.callTool({ name: 'open_file', arguments: { path: target } });
  assert.notEqual(out.isError, true); await client.close();
});
test('unc_and_junction_outside_allow_refused', { skip: process.platform !== 'win32' }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'epiora-junction-'));
  const outside = mkdtempSync(path.join(tmpdir(), 'epiora-outside-'));
  const junction = path.join(root, 'junction');
  symlinkSync(outside, junction, 'junction');
  copyFileSync(new URL('../../../fixtures/data/oswego.csv', import.meta.url).pathname, path.join(outside, 'oswego.csv'));
  const { client } = await clientFor({ allow: [root] });
  const out = await client.callTool({ name: 'open_file', arguments: { path: path.join(junction, 'oswego.csv') } });
  assert.equal(out.isError, true); await client.close();
});

test('client_roots_allow_file_reads', async () => {
  const file = new URL('../../../fixtures/data/oswego.csv', import.meta.url).pathname;
  const root = new URL('../../../fixtures/data/', import.meta.url);
  const { client } = await clientFor({ roots: [root.href] });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const out = await client.callTool({ name: 'open_file', arguments: { path: file } });
  assert.notEqual(out.isError, true);
  await client.close();
});
test('open_file_valid_csv_creates_session', async () => {
  const file = new URL('../../../fixtures/data/oswego.csv', import.meta.url).pathname;
  const dir = new URL('../../../fixtures/data/', import.meta.url).pathname;
  const { client } = await clientFor({ allow: [dir] });
  const out = await client.callTool({ name: 'open_file', arguments: { path: file } });
  if (out.isError) throw new Error(String((out.content as any[])[0]?.text));
  const env = (out as any).structuredContent;
  assert.equal(env.result.datasets.length, 1);
  assert.match(env.result.datasets[0].content_hash, /^[0-9a-f]{64}$/);
  await client.close();
});
async function openAllowed(client: Client, file: string) {
  const out = await client.callTool({ name:'open_file', arguments:{path:file} });
  if (out.isError) throw new Error(String((out.content as any[])[0]?.text));
  return (out as any).structuredContent;
}
function ctxNow() { return { timestamp:new Date().toISOString(), project:null, working_view:null }; }
test('tool_result_equals_engine_bytes', async () => {
  const file=new URL('../../../fixtures/data/oswego.csv',import.meta.url).pathname; const dir=new URL('../../../fixtures/data/',import.meta.url).pathname;
  const {client}=await clientFor({allow:[dir],allowRows:true}); const eng=engines(); const ctx=ctxNow();
  const inputs={numerator:3,denominator:10}; const directCalc=eng.core.calcRun('proportion',inputs,ctx);
  const toolCalc=await client.callTool({name:'run_calculator',arguments:{id:'proportion',inputs}}); const calcEnv=(toolCalc as any).structuredContent;
  assert.equal(canonicalJson(calcEnv.result),canonicalJson(directCalc.result));
  const opened=await openAllowed(client,file); const ds=opened.result.datasets[0];
  const bytes=new Uint8Array(await (await import('node:fs/promises')).readFile(file)); const ih=eng.importer.importFile(bytes,'oswego.csv',null); const snap=new Uint8Array(ih.toSnapshot('dataset',1)); const h=eng.core.datasetFromSnapshot(ds.dataset_id,1,snap);
  const opts={variables:['SEX'],stratify_by:null,include_missing:false,ci_method:'clopper_pearson'};
  const direct=eng.core.freq(h,opts,ctx); const tool=await client.callTool({name:'freq',arguments:{session_id:opened.result.session_id,dataset_id:ds.dataset_id,variables:['SEX'],stratify_by:null,include_missing:false,ci_method:'clopper_pearson'}});
  assert.equal(canonicalJson((tool as any).structuredContent.result),canonicalJson(direct.result)); h.free(); ih.free(); await client.close();
});
test('node_import_hash_equals_app_import_hash', async () => {
  const file=new URL('../../../fixtures/data/oswego.csv',import.meta.url).pathname; const dir=new URL('../../../fixtures/data/',import.meta.url).pathname;
  const {client}=await clientFor({allow:[dir]}); const opened=await openAllowed(client,file);
  const bytes=new Uint8Array(await (await import('node:fs/promises')).readFile(file)); const h=engines().importer.importFile(bytes,'oswego.csv',null);
  assert.equal(opened.result.datasets[0].content_hash,h.contentHash()); h.free(); await client.close();
});

test('legacy_import_hashes_equal_goldens', async () => {
  const cases = [
    ['../../../fixtures/legacy/samples/ei7/Sample/SampleDB.db', '../../../fixtures/legacy/golden/ei7/Sample/SampleDB/project.json'],
    ['../../../fixtures/legacy/samples/ei7/Sample/Sample.mdb', '../../../fixtures/legacy/golden/ei7/Sample/Sample/project.json'],
    ['../../../fixtures/legacy/samples/ei7/EColi/EColi.prj', '../../../fixtures/legacy/golden/ei7/EColi/EColi/project.json'],
  ] as const;
  const allow = new URL('../../../fixtures/legacy/samples/', import.meta.url).pathname;
  for (const [sampleUrl, goldenUrl] of cases) {
    const sample = new URL(sampleUrl, import.meta.url).pathname;
    const { client } = await clientFor({ allow: [allow] });
    const opened = await openAllowed(client, sample);
    const golden = JSON.parse(readFileSync(new URL(goldenUrl, import.meta.url), 'utf8'));
    const expected = new Map([...(golden.views ?? []), ...(golden.datasets ?? [])].map((v: any) => [v.name, v.hash]));
    for (const ds of opened.result.datasets) assert.equal(ds.content_hash, expected.get(ds.name), `${sample}:${ds.name}`);
    await client.close();
  }
});
test('reproduce_round_trips_receipt_v5', async () => {
  const file=new URL('../../../fixtures/data/oswego.csv',import.meta.url).pathname; const dir=new URL('../../../fixtures/data/',import.meta.url).pathname;
  const {client}=await clientFor({allow:[dir],allowRows:true}); const opened=await openAllowed(client,file); const ds=opened.result.datasets[0];
  const run=await client.callTool({name:'freq',arguments:{session_id:opened.result.session_id,dataset_id:ds.dataset_id,variables:['SEX'],stratify_by:null,include_missing:false,ci_method:'clopper_pearson'}}); const env=(run as any).structuredContent;
  const rep=await client.callTool({name:'reproduce',arguments:{result:env.result,receipt:env.receipt,files:[{name:'oswego.csv',path:file}]}});
  if(rep.isError) throw new Error(String((rep.content as any[])[0]?.text)); assert.equal((rep as any).structuredContent.result.status,'match'); await client.close();
});
test('list_without_allow_rows_is_rows_not_allowed', async () => {
  const file=new URL('../../../fixtures/data/oswego.csv',import.meta.url).pathname; const dir=new URL('../../../fixtures/data/',import.meta.url).pathname;
  const {client}=await clientFor({allow:[dir]}); const opened=await openAllowed(client,file); const ds=opened.result.datasets[0];
  const out=await client.callTool({name:'run_commands',arguments:{session_id:opened.result.session_id,dataset_id:ds.dataset_id,commands:'LIST'}});
  assert.equal((out as any).structuredContent.result.results[0].status,'rows_not_allowed'); await client.close();
});
test('freq_on_unique_id_field_needs_allow_rows', async () => {
  const file=new URL('../../../fixtures/data/oswego.csv',import.meta.url).pathname; const dir=new URL('../../../fixtures/data/',import.meta.url).pathname;
  const {client}=await clientFor({allow:[dir]}); const opened=await openAllowed(client,file); const ds=opened.result.datasets[0];
  const out=await client.callTool({name:'freq',arguments:{session_id:opened.result.session_id,dataset_id:ds.dataset_id,variables:['Name'],stratify_by:null,include_missing:false,ci_method:'clopper_pearson'}});
  assert.equal(out.isError,true); assert.match(String((out.content as any[])[0]?.text),/rows_not_allowed/); await client.close();
});
test('no_network_calls', async () => {
  const oldFetch=globalThis.fetch; globalThis.fetch=()=>{throw new Error('network disabled')};
  try { const {client}=await clientFor({allow:[]}); const out=await client.callTool({name:'run_calculator',arguments:{id:'proportion',inputs:{numerator:3,denominator:10}}}); assert.equal((out as any).isError !== true,true); await client.close(); }
  finally { globalThis.fetch=oldFetch; }
});
