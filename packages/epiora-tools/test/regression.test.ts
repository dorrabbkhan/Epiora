import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AjvImport from 'ajv';
import {
  AccessPolicy,
  allTools,
  canonicalJson,
  engines,
  SessionStore,
  sha256Hex,
} from '../src/index.ts';
import type { ToolContext } from '../src/index.ts';
import type { DatasetEntry } from '../src/session.ts';
import { modelSpecFromInput } from '../src/tools/regress.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fx = (...p: string[]) => path.join(repo, ...p);
const eng = engines();
const CTX = { timestamp: '2026-10-30T12:00:00Z', project: null, working_view: null };

const AjvCtor = (AjvImport as any).default ?? AjvImport;
const ajv = new AjvCtor({ strict: false, allErrors: true });
const validators = new Map<string, any>();
function validEnvelope(name: string, env: unknown): void {
  if (!validators.has(name)) {
    const doc = JSON.parse(readFileSync(fx('packages/epiora-tools/schemas', `${name}.json`), 'utf8'));
    validators.set(name, ajv.compile({ ...doc.definitions.output, definitions: doc.definitions }));
  }
  const validate = validators.get(name);
  assert.ok(validate(env), `${name}: ${ajv.errorsText(validate.errors)}`);
}

function columnInput(column: any): any {
  const values = column.values;
  const presence = new Uint8Array(values.map((v: any) => (v === null ? 0 : 1)));
  switch (column.type) {
    case 'integer':
      return { name: column.name, type: 'integer', values: new BigInt64Array(values.map((v: any) => v === null ? 0n : BigInt(v))), presence };
    case 'real':
      return { name: column.name, type: 'real', values: new Float64Array(values.map((v: any) => v ?? 0)), presence };
    case 'text': {
      const dictionary = [...new Set(values.filter((v: any) => v !== null))] as string[];
      const index = new Map(dictionary.map((s, i) => [s, i]));
      return { name: column.name, type: 'text', dictionary, codes: new Uint32Array(values.map((v: any) => v === null ? 0xffffffff : index.get(v) ?? 0)) };
    }
    case 'boolean':
      return { name: column.name, type: 'boolean', values: new Uint8Array(values.map((v: any) => v === null ? 255 : v ? 1 : 0)) };
    default:
      throw new Error(`unknown column type ${column.type}`);
  }
}

interface Harness {
  ctx: ToolContext;
  sessions: SessionStore;
  session: ReturnType<SessionStore['create']>;
  entries: Map<string, DatasetEntry>;
}

function harness(allow: string[] = []): Harness {
  const sessions = new SessionStore();
  const session = sessions.create();
  return {
    ctx: { engines: eng, sessions, access: new AccessPolicy(allow), allowRows: true },
    sessions,
    session,
    entries: new Map(),
  };
}

function datasetEntry(h: Harness, dataPath: string): DatasetEntry {
  const key = dataPath;
  const cached = h.entries.get(key);
  if (cached) return cached;
  const file = fx(dataPath);
  const bytes = new Uint8Array(readFileSync(file));
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const handle = eng.core.datasetFromColumns(doc.id, doc.version, doc.columns.map(columnInput));
  const snapshot = new Uint8Array(eng.core.datasetToSnapshot(handle));
  const hash = eng.core.datasetHash(handle);
  const rows = doc.columns[0]?.values.length ?? 0;
  handle.free();
  const entry = h.sessions.add(h.session, {
    name: doc.id,
    version: doc.version,
    snapshot,
    sourceSnapshot: snapshot,
    rowCount: rows,
    contentHash: hash,
    sourceHash: hash,
    source: [{
      name: path.basename(dataPath),
      size: bytes.length,
      sha256: sha256Hex(bytes),
      dataset_hash: hash,
    }],
    links: [],
    steps: [],
    asOf: CTX.timestamp,
    viewSha256: '',
    recipeSha256: '',
    settings: {},
  });
  h.entries.set(key, entry);
  return entry;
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

function inputTerm(text: string): any {
  const factors = text.split('*').map((name) => ({ type: 'variable', name }));
  return factors.length === 1 ? factors[0] : { type: 'interaction', terms: factors };
}

function toolInput(h: Harness, d: DatasetEntry, fixture: any): Record<string, unknown> {
  const input: Record<string, unknown> = {
    session_id: h.session.sessionId,
    dataset_id: d.datasetId,
    dependent: fixture.spec.dependent,
    terms: fixture.spec.terms.map(inputTerm),
    intercept: fixture.spec.intercept,
    conf: fixture.spec.conf,
  };
  if (fixture.spec.kind === 'regress') input.weight = fixture.spec.weight;
  return input;
}

function directModel(kind: 'regress' | 'logistic', d: DatasetEntry, fixture: any): { out?: any; error?: any } {
  const spec = JSON.stringify(engineSpec(fixture.spec));
  const ctx = JSON.stringify({
    ...CTX,
    dataset: { id: d.datasetId, version: d.version },
  });
  try {
    return { out: JSON.parse(eng.model[kind](d.sourceSnapshot, spec, ctx)) };
  } catch (error) {
    return { error };
  }
}

function fixtureRows(kind: 'regress' | 'logistic'): any[] {
  return readdirSync(fx('fixtures/model'))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => JSON.parse(readFileSync(fx('fixtures/model', file), 'utf8')))
    .filter((fixture) => fixture.spec.kind === kind);
}

function toolNamed(name: string): any {
  const tool = allTools().find((t) => t.name === name);
  assert.ok(tool, `${name} tool is not registered`);
  return tool;
}

async function runFixture(h: Harness, fixture: any): Promise<{ env?: any; direct: { out?: any; error?: any }; toolError?: any; d: DatasetEntry }> {
  const kind = fixture.spec.kind as 'regress' | 'logistic';
  const tool = toolNamed(kind);
  const d = datasetEntry(h, fixture.data);
  const direct = directModel(kind, d, fixture);
  let env;
  let toolError;
  try {
    env = await tool.handler(toolInput(h, d, fixture), h.ctx);
  } catch (error) {
    toolError = error;
  }
  return { env, direct, toolError, d };
}

async function expectEngineBytes(kind: 'regress' | 'logistic'): Promise<void> {
  const h = harness();
  let count = 0;
  for (const fixture of fixtureRows(kind)) {
    const { env, direct, toolError } = await runFixture(h, fixture);
    if (direct.error) {
      assert.ok(toolError, `${fixture.case}: tool did not pass through ${direct.error.code}`);
      assert.equal((toolError as any).code, (direct.error as any).code, fixture.case);
      assert.equal((toolError as any).message, (direct.error as any).message, fixture.case);
    } else {
      if (toolError) throw toolError;
      validEnvelope(kind, env);
      assert.equal(canonicalJson(env.result), canonicalJson(direct.out.result), fixture.case);
      assert.equal(canonicalJson(env.notes), canonicalJson(direct.out.notes ?? []), `${fixture.case} notes`);
    }
    count += 1;
  }
  assert.ok(count > 0, `${kind} corpus is vacuous`);
}

test('regress_tool_equals_engine_bytes', async () => {
  await expectEngineBytes('regress');
});

test('logistic_tool_equals_engine_bytes', async () => {
  await expectEngineBytes('logistic');
});

test('typed_level_terms_convert_to_engine_labels', () => {
  const term = (variable: string, type: string, value: unknown) => ({
    type: 'level',
    variable,
    level: { type, value },
  });
  const spec = modelSpecFromInput({
    dependent: 'y',
    terms: [
      term('i', 'integer', 2),
      term('r', 'real', 1),
      term('t', 'text', 'alpha'),
      term('b', 'boolean', true),
      term('d', 'date', 0),
      term('h', 'time', 3661),
      term('u', 'date_time', 90061),
    ],
  }, 'regress');
  assert.deepEqual(spec.terms, [
    { Level: { var: 'i', level: '2' } },
    { Level: { var: 'r', level: '1.0' } },
    { Level: { var: 't', level: 'alpha' } },
    { Level: { var: 'b', level: 'TRUE' } },
    { Level: { var: 'd', level: '1970-01-01' } },
    { Level: { var: 'h', level: '01:01:01' } },
    { Level: { var: 'u', level: '1970-01-02 01:01:01' } },
  ]);
});

test('level_term_result_equals_engine_bytes', async () => {
  const h = harness();
  const fixture = JSON.parse(readFileSync(fx('fixtures/model/regress_categorical.json'), 'utf8'));
  const d = datasetEntry(h, fixture.data);
  const spec = {
    dependent: 'y',
    terms: [{ Level: { var: 'grp', level: 'beta' } }],
    weight: null,
    intercept: true,
    conf: 0.95,
  };
  const direct = JSON.parse(eng.model.regress(d.sourceSnapshot, JSON.stringify(spec), JSON.stringify({
    ...CTX,
    dataset: { id: d.datasetId, version: d.version },
  })));
  const env = await toolNamed('regress').handler({
    session_id: h.session.sessionId,
    dataset_id: d.datasetId,
    dependent: 'y',
    terms: [{ type: 'level', variable: 'grp', level: { type: 'text', value: 'beta' } }],
    weight: null,
    intercept: true,
    conf: 0.95,
  }, h.ctx);
  validEnvelope('regress', env);
  assert.deepEqual(env.receipt.options.terms, spec.terms);
  assert.equal(canonicalJson(env.result), canonicalJson(direct.result));
});

test('separation_passes_undefined_through', async () => {
  const h = harness();
  for (const name of ['logistic_complete_separation', 'logistic_quasi_separation']) {
    const fixture = JSON.parse(readFileSync(fx('fixtures/model', `${name}.json`), 'utf8'));
    const { env, direct, toolError } = await runFixture(h, fixture);
    assert.ifError(direct.error);
    if (toolError) throw toolError;
    validEnvelope('logistic', env);
    assert.deepEqual(env.result.coef.x, { undefined: 'separation' }, `${name} coefficient`);
    assert.deepEqual(env.result.or.x, { undefined: 'separation' }, `${name} odds ratio`);
    assert.ok(env.notes.some((note: any) => note.code === 'model_separation'), `${name} note`);
  }
});

test('r_script_present_for_model_results', async () => {
  const h = harness();
  for (const name of ['regress_continuous', 'logistic_continuous']) {
    const fixture = JSON.parse(readFileSync(fx('fixtures/model', `${name}.json`), 'utf8'));
    const { env, direct, toolError, d } = await runFixture(h, fixture);
    assert.ifError(direct.error);
    if (toolError) throw toolError;
    validEnvelope(fixture.spec.kind, env);
    assert.equal(typeof env.r_script, 'string', `${name} tool envelope r_script`);
    const exported = await toolNamed('export_r').handler({
      receipt: env.receipt,
      session_id: h.session.sessionId,
      dataset_id: d.datasetId,
    }, h.ctx);
    validEnvelope('export_r', exported);
    assert.equal(typeof exported.result.r_script, 'string', `${name} export_r result`);
    assert.equal(exported.result.r_script, env.r_script, `${name} export_r matches envelope`);
  }
});

test('reproduce_round_trips_regression_receipts', async () => {
  const h = harness([fx('fixtures/data')]);
  const opened = await toolNamed('open_file').handler({ path: fx('fixtures/data/oswego.csv') }, h.ctx);
  const dataset = opened.result.datasets[0];
  const cases = [
    ['regress', { dependent: 'AGE', terms: [{ type: 'variable', name: 'SEX' }] }],
    ['logistic', { dependent: 'ILL', terms: [{ type: 'variable', name: 'AGE' }] }],
  ] as const;
  for (const [kind, options] of cases) {
    const env = await toolNamed(kind).handler({
      session_id: opened.result.session_id,
      dataset_id: dataset.dataset_id,
      ...options,
    }, h.ctx);
    validEnvelope(kind, env);
    const reproduced = await toolNamed('reproduce').handler({
      result: env.result,
      receipt: env.receipt,
      files: [{ name: 'oswego.csv', path: fx('fixtures/data/oswego.csv') }],
    }, h.ctx);
    assert.equal(reproduced.result.status, 'match', kind);
    assert.equal(reproduced.result.receipt_sha256, env.receipt.receipt_sha256, kind);
  }
});
