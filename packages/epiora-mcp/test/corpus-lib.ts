import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AjvImport from 'ajv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.ts';
import { canonicalJson, engines, SessionStore, sha256Hex } from '@epiora-placeholder/tools';
import type { DatasetEntry } from '../../epiora-tools/src/session.ts';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const fx = (...p: string[]) => path.join(repo, ...p);
export const eng = engines();
export const CTX = { timestamp: '2026-10-30T12:00:00Z', project: null, working_view: null };

const AjvCtor = (AjvImport as any).default ?? AjvImport;
const ajv = new AjvCtor({ strict: false, allErrors: true });
const validators = new Map<string, any>();
export function validEnvelope(name: string, env: unknown): void {
  if (!validators.has(name)) {
    const doc = JSON.parse(readFileSync(fx('packages/epiora-tools/schemas', `${name}.json`), 'utf8'));
    validators.set(name, ajv.compile({ ...doc.definitions.output, definitions: doc.definitions }));
  }
  const validate = validators.get(name);
  assert.ok(validate(env), `${name}: ${ajv.errorsText(validate.errors)}`);
}

export async function clientFor(opts: { allow?: string[]; allowRows?: boolean; sessions?: SessionStore } = {}) {
  const server = createServer({
    allow: opts.allow ?? [],
    allowRows: opts.allowRows ?? false,
    ...(opts.sessions === undefined ? {} : { sessions: opts.sessions }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'corpus-client', version: '0' }, { capabilities: {} });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, server };
}

export async function callTool(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  const out = await client.callTool({ name, arguments: args });
  if (out.isError) throw new Error(String((out.content as any[])[0]?.text));
  return (out as any).structuredContent;
}

function columnInput(column: any): any {
  const values = column.values;
  const presence = new Uint8Array(values.map((v: any) => (v === null ? 0 : 1)));
  switch (column.type) {
    case 'integer': return { name: column.name, type: 'integer', values: new BigInt64Array(values.map((v: any) => v === null ? 0n : BigInt(v))), presence };
    case 'real': return { name: column.name, type: 'real', values: new Float64Array(values.map((v: any) => v ?? 0)), presence };
    case 'date': return { name: column.name, type: 'date', values: new Int32Array(values.map((v: any) => v === null ? 0 : Math.floor(Date.parse(`${v}T00:00:00Z`) / 86400000))), presence };
    case 'text': {
      const dictionary = [...new Set(values.filter((v: any) => v !== null))] as string[];
      const index = new Map(dictionary.map((s, i) => [s, i]));
      return { name: column.name, type: 'text', dictionary, codes: new Uint32Array(values.map((v: any) => v === null ? 0xffffffff : index.get(v) ?? 0)) };
    }
    case 'boolean': return { name: column.name, type: 'boolean', values: new Uint8Array(values.map((v: any) => v === null ? 255 : v ? 1 : 0)) };
    default: throw new Error(`unknown column type ${column.type}`);
  }
}

function datasetEntry(id: string, sessions: SessionStore, session: any): DatasetEntry {
  const file = fx('fixtures/data', `${id}.dataset.json`);
  const bytes = new Uint8Array(readFileSync(file));
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const h = eng.core.datasetFromColumns(doc.id, doc.version, doc.columns.map(columnInput));
  const snapshot = new Uint8Array(eng.core.datasetToSnapshot(h));
  const hash = eng.core.datasetHash(h);
  const rows = doc.columns[0]?.values.length ?? 0;
  h.free();
  return sessions.add(session, {
    name: id, version: doc.version, snapshot, sourceSnapshot: snapshot, rowCount: rows,
    contentHash: hash, sourceHash: hash,
    source: [{ name: `${id}.dataset.json`, size: bytes.length, sha256: sha256Hex(bytes), dataset_hash: hash }],
    links: [], steps: [], asOf: CTX.timestamp, viewSha256: '', recipeSha256: '', settings: {},
  });
}

function jsonFiles(dir: string): string[] {
  return readdirSync(fx(dir)).filter((f) => f.endsWith('.json')).sort().map((f) => fx(dir, f));
}

function calcCases(): Array<{ id: string; inputs: any }> {
  const out: Array<{ id: string; inputs: any }> = [];
  for (const family of readdirSync(fx('fixtures/calc'), { withFileTypes: true })) {
    if (!family.isDirectory()) continue;
    for (const file of jsonFiles(`fixtures/calc/${family.name}`)) {
      const row = JSON.parse(readFileSync(file, 'utf8'));
      out.push({ id: family.name, inputs: row.inputs });
    }
  }
  const random = JSON.parse(readFileSync(fx('crates/epiora-core/tests/golden/random_numbers.json'), 'utf8'));
  for (const row of random.cases) out.push({ id: 'random_numbers', inputs: row.inputs });
  return out;
}

interface ProcedureCase { kind: 'procedure'; fixture: string; row: any; name: 'freq'|'tables'|'means'; options: any; toolInput: any }
interface ModelCase { kind: 'model'; fixture: string; row: any; name: 'regress'|'logistic'; spec: any; toolInput: any }
type ProcCase = ProcedureCase | ModelCase;

function inputTerm(text: string): any {
  const factors = text.split('*').map((name) => ({ type: 'variable', name }));
  return factors.length === 1 ? factors[0] : { type: 'interaction', terms: factors };
}

function engineTerm(text: string): any {
  const factors = text.split('*').map((name) => ({ Var: name }));
  return factors.length === 1 ? factors[0] : { Interaction: factors };
}

function engineSpec(spec: any): any {
  return {
    dependent: spec.dependent,
    terms: spec.terms.map(engineTerm),
    weight: spec.weight,
    intercept: spec.intercept,
    conf: spec.conf,
  };
}

function csvCell(value: unknown, type?: string): string {
  if (value === null) return '';
  let text = String(value);
  if (type === 'real' && typeof value === 'number' && Number.isInteger(value)) text = `${text}.0`;
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function datasetCsvText(doc: any): string {
  const rows = doc.columns[0]?.values.length ?? 0;
  const lines = [];
  for (let row = 0; row < rows; row++) lines.push(doc.columns.map((column: any) => csvCell(column.values[row], column.type)).join(','));
  return `${doc.columns.map((column: any) => csvCell(column.name)).join(',')}\n${lines.join('\n')}\n`;
}

function directModel(kind: 'regress' | 'logistic', d: DatasetEntry, spec: unknown): { out?: any; error?: any } {
  const ctx = JSON.stringify({
    ...CTX,
    dataset: { id: d.datasetId, version: d.version },
  });
  try {
    return { out: JSON.parse(eng.model[kind](d.sourceSnapshot, JSON.stringify(spec), ctx)) };
  } catch (error) {
    return { error };
  }
}

export function modelFixtureFiles(): string[] {
  return jsonFiles('fixtures/model').map((file) => path.relative(repo, file));
}

function procedureCases(): ProcCase[] {
  const out: ProcCase[] = [];
  const add = (file: string) => {
    const row = JSON.parse(readFileSync(file, 'utf8'));
    const i = row.inputs;
    if (row.procedure === 'freq') {
      const options = { variables: [i.variable], stratify_by: i.stratify_by ?? null, include_missing: i.include_missing ?? false, ci_method: 'clopper_pearson' };
      out.push({ kind: 'procedure', fixture: file, row, name: 'freq', options, toolInput: { ...options } });
    } else if (row.procedure === 'means') {
      const options = { variable: i.variable, group_by: i.group_by ?? null, include_missing: i.include_missing ?? false };
      out.push({ kind: 'procedure', fixture: file, row, name: 'means', options, toolInput: { ...options } });
    } else if ((row.procedure === 'two_by_two' || row.procedure === 'stratified_two_by_two') && typeof i.dataset === 'string') {
      const stratify = typeof i.stratify_by === 'string' ? [i.stratify_by] : [];
      const options = {
        exposure: { name: i.exposure, levels: null }, outcome: { name: i.outcome, levels: null },
        stratify_by: stratify, include_missing: false,
      };
      out.push({ kind: 'procedure', fixture: file, row, name: 'tables', options, toolInput: { ...options } });
    }
  };
  for (const file of [...jsonFiles('fixtures/freq'), ...jsonFiles('fixtures/means'), ...jsonFiles('fixtures/2x2'), ...jsonFiles('fixtures/stratified')]) add(file);
  for (const file of jsonFiles('fixtures/model')) {
    const row = JSON.parse(readFileSync(file, 'utf8'));
    const toolInput: Record<string, unknown> = {
      dependent: row.spec.dependent,
      terms: row.spec.terms.map(inputTerm),
      intercept: row.spec.intercept,
      conf: row.spec.conf,
    };
    if (row.spec.kind === 'regress') toolInput.weight = row.spec.weight;
    out.push({ kind: 'model', fixture: file, row, name: row.spec.kind, spec: engineSpec(row.spec), toolInput });
  }
  return out;
}

export function expectedCorpusCount(): number {
  return calcCases().length + procedureCases().length;
}

export interface CorpusRun {
  total: number;
  modelFiles: string[];
}

export async function runCorpus(client?: Client, sessions = new SessionStore()): Promise<CorpusRun> {
  const session = sessions.create();
  const entries = new Map<string, DatasetEntry>();
  const entry = (id: string) => {
    if (!entries.has(id)) entries.set(id, datasetEntry(id, sessions, session));
    return entries.get(id)!;
  };
  const modelDir = mkdtempSync(path.join(tmpdir(), 'epiora-model-corpus-'));
  const modelData = new Map<string, { name: string; path: string; contentHash: string }>();
  const modelCsv = (datasetPath: string) => {
    if (!modelData.has(datasetPath)) {
      const doc = JSON.parse(readFileSync(fx(datasetPath), 'utf8'));
      const h = eng.core.datasetFromColumns(doc.id, doc.version, doc.columns.map(columnInput));
      const contentHash = eng.core.datasetHash(h);
      h.free();
      const name = `${path.basename(datasetPath, '.dataset.json')}.csv`;
      const file = path.join(modelDir, name);
      writeFileSync(file, datasetCsvText(doc));
      modelData.set(datasetPath, { name, path: file, contentHash });
    }
    return modelData.get(datasetPath)!;
  };
  const c = client ?? (await clientFor({ sessions, allowRows: true, allow: [modelDir] })).client;
  const visitedModel = new Set<string>();
  let cases = 0;
  try {
    const seenCalc = new Set<string>();
    for (const row of calcCases()) {
      seenCalc.add(row.id);
      const direct = eng.core.calcRun(row.id, row.inputs, CTX);
      const env = await callTool(c, 'run_calculator', { id: row.id, inputs: row.inputs });
      validEnvelope('run_calculator', env);
      assert.equal(canonicalJson(env.result), canonicalJson(direct.result), `calc ${row.id}`);
      cases++;
    }
    assert.equal(seenCalc.size, eng.core.calcRegistry().length, 'every calculator in the registry has a corpus case');
    for (const row of procedureCases()) {
      if (row.kind === 'procedure') {
        const d = entry(row.row.inputs.dataset);
        const h = eng.core.datasetFromSnapshot(d.datasetId, d.version, d.sourceSnapshot);
        let direct: any;
        try { direct = eng.core[row.name](h, row.options, CTX); } finally { h.free(); }
        const env = await callTool(c, row.name, { session_id: session.sessionId, dataset_id: d.datasetId, ...row.toolInput });
        validEnvelope(row.name, env);
        assert.equal(canonicalJson(env.result), canonicalJson(direct.result), `${row.name} ${row.fixture}`);
      } else {
        const data = modelCsv(row.row.data);
        const opened = await callTool(c, 'open_file', { path: data.path });
        validEnvelope('open_file', opened);
        const summary = opened.result.datasets[0];
        assert.equal(summary.content_hash, data.contentHash, `${row.fixture} CSV round trip`);
        const d = sessions.dataset(opened.result.session_id, summary.dataset_id);
        const direct = directModel(row.name, d, row.spec);
        const args = { session_id: opened.result.session_id, dataset_id: summary.dataset_id, ...row.toolInput };
        if (direct.error) {
          const raw = await c.callTool({ name: row.name, arguments: args });
          assert.equal(raw.isError, true, `${row.name} ${row.fixture}: client did not return the engine error`);
          const text = String((raw.content as any[])[0]?.text);
          assert.equal(text, `${(direct.error as any).code}: ${(direct.error as any).message}`, `${row.name} ${row.fixture}`);
        } else {
          const env = await callTool(c, row.name, args);
          validEnvelope(row.name, env);
          assert.equal(canonicalJson(env.result), canonicalJson(direct.out.result), `${row.name} ${row.fixture}`);
          assert.equal(canonicalJson(env.notes), canonicalJson(direct.out.notes ?? []), `${row.name} ${row.fixture} notes`);
          const reproduced = await callTool(c, 'reproduce', {
            result: env.result,
            receipt: env.receipt,
            files: [{ name: data.name, path: data.path }],
          });
          validEnvelope('reproduce', reproduced);
          assert.equal(reproduced.result.status, 'match', `${row.name} ${row.fixture} reproduce`);
          assert.equal(reproduced.result.receipt_sha256, env.receipt.receipt_sha256, `${row.name} ${row.fixture} reproduce receipt`);
        }
        visitedModel.add(path.relative(repo, row.fixture));
      }
      cases++;
    }
  } finally {
    if (!client) await c.close();
  }
  return { total: cases, modelFiles: [...visitedModel].sort() };
}

export function importCaseDirs(): string[] {
  return readdirSync(fx('fixtures/import'), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();
}

export async function runImportCorpus(client: Client): Promise<number> {
  let cases = 0;
  for (const name of importCaseDirs()) {
    const dir = fx('fixtures/import', name);
    const expected = JSON.parse(readFileSync(path.join(dir, 'expected.json'), 'utf8'));
    const file = path.join(dir, expected.file);
    const bytes = new Uint8Array(readFileSync(file));
    const settings = expected.settings ?? {};
    if (expected.expect_error) {
      let directCode = '';
      try { eng.importer.importFile(bytes, expected.file, settings); } catch (e) { directCode = String((e as any).code); }
      const out = await client.callTool({ name: 'open_file', arguments: { path: file, settings } });
      assert.equal(out.isError, true, name);
      assert.match(String((out.content as any[])[0]?.text), new RegExp(`${expected.expect_error.code}|${directCode}`));
    } else {
      const direct = eng.importer.importFile(bytes, expected.file, settings);
      const env = await callTool(client, 'open_file', { path: file, settings });
      validEnvelope('open_file', env);
      assert.equal(env.result.datasets[0].content_hash, direct.contentHash(), name);
      direct.free();
    }
    cases++;
  }
  return cases;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name === 'project.json') out.push(p);
  }
  return out.sort();
}

export function legacyProjects(): string[] {
  return walk(fx('fixtures/legacy/golden'));
}

function legacyOpenPath(projectFile: string, project: any): string {
  const raw = String(project.source.path);
  const data = raw.startsWith('fixtures/') ? fx(raw) : path.resolve(path.dirname(projectFile), raw);
  const prj = data.replace(/\.(mdb|accdb|db)$/i, '.prj');
  if (/^ei7_/.test(String(project.source_format)) && readdirSync(path.dirname(data)).includes(path.basename(prj))) return prj;
  return data;
}

export async function runLegacyCorpus(client: Client): Promise<number> {
  let projects = 0;
  for (const projectFile of legacyProjects()) {
    const golden = JSON.parse(readFileSync(projectFile, 'utf8'));
    const source = legacyOpenPath(projectFile, golden);
    const env = await callTool(client, 'open_file', { path: source });
    validEnvelope('open_file', env);
    const expected = new Map<string, string>();
    for (const v of golden.views ?? []) expected.set(v.name, v.hash);
    for (const l of golden.links ?? []) if (l.kind === 'grid' && l.hash) expected.set(l.child, l.hash);
    if (expected.size > 0) {
      assert.equal(env.result.datasets.length, expected.size, `${projectFile}: dataset count`);
      for (const ds of env.result.datasets) assert.equal(ds.content_hash, expected.get(ds.name), `${projectFile}:${ds.name}`);
      const described = await callTool(client, 'describe_dataset', { session_id: env.result.session_id, dataset_id: env.result.datasets[0].dataset_id });
      validEnvelope('describe_dataset', described);
    } else {
      assert.equal((golden.views ?? []).length, 0, `${projectFile}: empty golden project`);
    }
    projects++;
  }
  return projects;
}
