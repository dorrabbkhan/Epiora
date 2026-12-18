import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, engines } from '@epiora-placeholder/tools';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repo, 'packages/epiora-cli/src/main.ts');
const fx = (...parts: string[]) => path.join(repo, ...parts);
const eng = engines();
const CTX = { timestamp: '2026-10-30T12:00:00Z', project: null, working_view: null };

function fixtureFiles(): string[] {
  return readdirSync(fx('fixtures/model')).filter((file) => file.endsWith('.json')).sort();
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

function fixtureHash(doc: any): string {
  const handle = eng.core.datasetFromColumns(doc.id, doc.version, doc.columns.map(columnInput));
  try {
    return eng.core.datasetHash(handle);
  } finally {
    handle.free();
  }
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

function commandLine(fixture: any): string {
  const spec = fixture.spec;
  const words = [spec.kind.toUpperCase(), spec.dependent, '=', ...spec.terms];
  if (spec.weight !== null) words.push(`WEIGHTVAR=${spec.weight}`);
  if (!spec.intercept) words.push('NOINTERCEPT');
  words.push(`PVALUE=${spec.conf}`);
  return words.join(' ');
}

function prepareCase(dir: string, fixture: any): { dataName: string; dataPath: string; programPath: string; contentHash: string } {
  const dataName = `${path.basename(fixture.data, '.dataset.json')}.csv`;
  const dataPath = path.join(dir, dataName);
  const doc = JSON.parse(readFileSync(fx(fixture.data), 'utf8'));
  if (!existsSync(dataPath)) writeFileSync(dataPath, datasetCsvText(doc));
  const programPath = path.join(dir, `${fixture.case}.pgm`);
  writeFileSync(programPath, `${commandLine(fixture)}\n`);
  return { dataName, dataPath, programPath, contentHash: fixtureHash(doc) };
}

function runCli(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 180_000,
  });
}

function importedDataset(dataPath: string): { snapshot: Uint8Array; contentHash: string } {
  const bytes = new Uint8Array(readFileSync(dataPath));
  const handle = eng.importer.importFile(bytes, path.basename(dataPath), null);
  try {
    return { snapshot: new Uint8Array(handle.toSnapshot('dataset', 1)), contentHash: handle.contentHash() };
  } finally {
    handle.free();
  }
}

function directModel(kind: 'regress' | 'logistic', snapshot: Uint8Array, spec: unknown): { out?: any; error?: any } {
  const ctx = JSON.stringify({
    ...CTX,
    dataset: { id: 'cli-regression-corpus', version: 1 },
  });
  try {
    return { out: JSON.parse(eng.model[kind](snapshot, JSON.stringify(spec), ctx)) };
  } catch (error) {
    return { error };
  }
}

function runCase(dir: string, fixture: any) {
  const prepared = prepareCase(dir, fixture);
  const proc = runCli(['run', prepared.programPath, '--data', prepared.dataPath, '--format', 'json']);
  assert.notEqual(proc.stdout, '', `${fixture.case}: CLI emitted no JSON stdout\nstderr:\n${proc.stderr}`);
  const envelope = JSON.parse(proc.stdout);
  assert.equal(envelope.result.results.length, 1, `${fixture.case}: expected one command result`);
  const imported = importedDataset(prepared.dataPath);
  assert.equal(imported.contentHash, prepared.contentHash, `${fixture.case} CSV round trip`);
  return {
    proc,
    row: envelope.result.results[0],
    direct: directModel(fixture.spec.kind, imported.snapshot, engineSpec(fixture.spec)),
    prepared,
  };
}

test('regression_corpus_json_equals_engine_bytes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-model-corpus-'));
  const files = fixtureFiles();
  const visited: string[] = [];
  for (const file of files) {
    const fixture = JSON.parse(readFileSync(fx('fixtures/model', file), 'utf8'));
    const { proc, row, direct } = runCase(dir, fixture);
    if (direct.error) {
      assert.equal(proc.status, 1, `${fixture.case}: stdout:\n${proc.stdout}\nstderr:\n${proc.stderr}`);
      assert.equal(row.status, 'engine_error', fixture.case);
      assert.equal(row.error.code, (direct.error as any).code, fixture.case);
      assert.equal(row.error.message, (direct.error as any).message, fixture.case);
      assert.equal(proc.stderr, `${(direct.error as any).code}: ${(direct.error as any).message}\n`, fixture.case);
    } else {
      assert.equal(proc.status, 0, `${fixture.case}: stdout:\n${proc.stdout}\nstderr:\n${proc.stderr}`);
      assert.equal(proc.stderr, '', fixture.case);
      assert.equal(row.status, 'ok', fixture.case);
      const result = row.output.result;
      assert.equal(canonicalJson(result), canonicalJson(direct.out.result), fixture.case);
    }
    visited.push(file);
  }
  assert.equal(visited.length, files.length, 'every fixtures/model file was visited');
  assert.deepEqual(visited, files);
});

test('cli_reproduce_round_trips_one_regress_and_one_logistic', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'epiora-cli-model-reproduce-'));
  for (const file of ['regress_continuous.json', 'logistic_continuous.json']) {
    const fixture = JSON.parse(readFileSync(fx('fixtures/model', file), 'utf8'));
    const { proc, row, direct, prepared } = runCase(dir, fixture);
    assert.ifError(direct.error);
    assert.equal(proc.status, 0, `${fixture.case}: stdout:\n${proc.stdout}\nstderr:\n${proc.stderr}`);
    const document = {
      result: row.output.result,
      receipt: row.output.receipt,
      files: [{ name: prepared.dataName, path: prepared.dataName }],
    };
    const receiptPath = path.join(dir, `${fixture.case}.receipt.json`);
    writeFileSync(receiptPath, JSON.stringify(document));
    const reproduced = runCli(['reproduce', receiptPath, '--format', 'json']);
    assert.equal(reproduced.status, 0, `${fixture.case}: stdout:\n${reproduced.stdout}\nstderr:\n${reproduced.stderr}`);
    const envelope = JSON.parse(reproduced.stdout);
    assert.equal(envelope.result.status, 'match', fixture.case);
    assert.equal(envelope.result.receipt_sha256, row.output.receipt.receipt_sha256, fixture.case);
  }
});
