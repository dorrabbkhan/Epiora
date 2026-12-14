#!/usr/bin/env node
// Generates the independent, deterministic bridge golden files. The output is
// deliberately data-only: schemas, labels, links, row counts and content
// hashes, never row-level export data.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { datasetHashHex, writeJson } from '../../fixtures/legacy/emit.mjs';
import { parseRedcapDictionary, parseXlsForm } from './formspec.mjs';
import { mapRedcapExport } from './map-redcap.mjs';
import { mapXlsExport } from './map-xls.mjs';

function parseArgs(argv) {
  const out = { fixtures: 'fixtures/bridge', out: null, check: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      out.check = true;
      continue;
    }
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${arg}`);
    const key = arg.slice(2).replaceAll('-', '_');
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${arg}`);
    out[key] = value;
    i += 1;
  }
  if (!out.out) out.out = path.join(out.fixtures, 'golden');
  return out;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function read(file) {
  return fs.readFileSync(file);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fileEntry(fixtures, file) {
  const bytes = read(path.join(fixtures, file));
  return { path: file.split(path.sep).join('/'), sha256: sha256(bytes), bytes: bytes.length };
}

function projectFiles(fixtures, relativeDir, extra = []) {
  const root = path.join(fixtures, relativeDir);
  const names = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(relativeDir, entry.name));
  return [...names, ...extra]
    .map((file) => fileEntry(fixtures, file))
    .sort((a, b) => a.path.localeCompare(b.path));
}

function choiceValueLabels(field) {
  if (!['select_one', 'select_multiple_original'].includes(field.kind) || field.choices.length === 0) return null;
  return Object.fromEntries(field.choices.map((choice) => [choice.code, choice.label]));
}

function choiceValueTranslations(field) {
  if (!['select_one', 'select_multiple_original'].includes(field.kind)) return null;
  const entries = field.choices
    .filter((choice) => Object.keys(choice.translations || {}).length > 0)
    .map((choice) => [choice.code, choice.translations]);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function datasetSummary(dataset, links) {
  const schema = dataset.columns.map((column) => {
    const field = column.field;
    return {
      name: column.name,
      type: column.type,
      kind: field.kind,
      source: field.sourceName || null,
      form: field.form || null,
      system: field.system === true,
    };
  });
  const labels = {};
  const labelTranslations = {};
  const valueLabels = {};
  const valueLabelTranslations = {};
  for (const column of dataset.columns) {
    const field = column.field;
    if (field.label) labels[column.name] = field.label;
    if (Object.keys(field.translations || {}).length > 0) labelTranslations[column.name] = field.translations;
    const values = choiceValueLabels(field);
    if (values) valueLabels[column.name] = values;
    const translations = choiceValueTranslations(field);
    if (translations) valueLabelTranslations[column.name] = translations;
  }
  const rowCount = dataset.columns[0]?.values.length ?? 0;
  if (!dataset.columns.every((column) => column.values.length === rowCount)) {
    throw new Error(`dataset ${dataset.id} has ragged generated columns`);
  }
  return {
    name: dataset.id,
    schema,
    labels,
    label_translations: labelTranslations,
    value_labels: valueLabels,
    value_label_translations: valueLabelTranslations,
    links: links.filter((link) => link.parent === dataset.id || link.child === dataset.id),
    row_count: rowCount,
    content_hash: datasetHashHex(dataset),
  };
}

function projectGolden({ platform, project, key, mapped, sources, extra = {} }) {
  return {
    format: 1,
    generated_by: 'scripts/bridge/golden.mjs',
    platform,
    project,
    key,
    links: mapped.links,
    report: mapped.report,
    source_files: sources,
    datasets: mapped.datasets.map((dataset) => datasetSummary(dataset, mapped.links)),
    ...extra,
  };
}

function versionedKoboForms(projectDir) {
  const forms = ['kobo_v1.xlsx', 'kobo_v2.xlsx'].map((file) => ({
    file,
    form: parseXlsForm(read(path.join(projectDir, file))),
  })).sort((a, b) => Number(a.form.version) - Number(b.form.version));
  const assetFile = path.join(projectDir, 'recorded', 'asset.json');
  const uidToVersion = {};
  if (fs.existsSync(assetFile)) {
    for (const version of readJson(assetFile).body.deployed_versions?.results || []) {
      uidToVersion[version.uid] = String(version.version_number);
    }
  }
  const byVersion = new Map(forms.map(({ form }) => [String(form.version), form]));
  const fieldAvailable = (datasetName, fieldName, rawVersion) => {
    if (!rawVersion) return true;
    const version = uidToVersion[rawVersion] ?? String(rawVersion);
    const form = byVersion.get(version);
    if (!form) return true;
    const dataset = form.datasets.find((candidate) => candidate.name === datasetName);
    if (!dataset) return true;
    return dataset.fields.some((field) => field.name === fieldName);
  };
  return {
    primary: forms[forms.length - 1].form,
    fieldAvailable,
    versions: forms.map(({ file, form }) => ({ version: String(form.version), form_file: file })),
    version_uid_map: uidToVersion,
  };
}

function koboGolden(fixtures) {
  const relative = path.join('kobo', 'epiora_bridge_kobo');
  const projectDir = path.join(fixtures, relative);
  const versions = versionedKoboForms(projectDir);
  const mapped = mapXlsExport(
    versions.primary,
    { format: 'xlsx', bytes: read(path.join(projectDir, 'export.xlsx')) },
    { platform: 'kobo', fieldAvailable: versions.fieldAvailable },
  );
  const assetRelative = path.join(relative, 'recorded', 'asset.json');
  return ['kobo-epiora_bridge_kobo.json', projectGolden({
    platform: 'kobo',
    project: 'epiora_bridge_kobo',
    key: mapped.key,
    mapped,
    sources: projectFiles(fixtures, relative, [assetRelative]),
    extra: { form_versions: versions.versions, version_uid_map: versions.version_uid_map },
  })];
}

function odkGolden(fixtures) {
  const relative = path.join('odk', 'epiora_bridge_odk');
  const projectDir = path.join(fixtures, relative);
  const form = parseXlsForm(read(path.join(projectDir, 'odk_v1.xlsx')));
  const mapped = mapXlsExport(
    form,
    { format: 'zip', bytes: read(path.join(projectDir, 'submissions.csv.zip')) },
    { platform: 'odk' },
  );
  return ['odk-epiora_bridge_odk.json', projectGolden({
    platform: 'odk',
    project: 'epiora_bridge_odk',
    key: mapped.key,
    mapped,
    sources: projectFiles(fixtures, relative),
  })];
}

function redcapGolden(fixtures, project) {
  const relative = path.join('redcap', project);
  const projectDir = path.join(fixtures, relative);
  const form = parseRedcapDictionary(read(path.join(projectDir, 'dictionary.csv')));
  const mapped = mapRedcapExport(form, read(path.join(projectDir, 'data.csv')));
  return [`redcap-${project}.json`, projectGolden({
    platform: 'redcap',
    project,
    key: mapped.key,
    mapped,
    sources: projectFiles(fixtures, relative),
  })];
}

export function generateGoldens(fixtures) {
  const entries = [
    koboGolden(fixtures),
    odkGolden(fixtures),
    redcapGolden(fixtures, 'validation-types-1'),
    redcapGolden(fixtures, 'longitudinal'),
    redcapGolden(fixtures, 'longitudinal-with-repeating-instrument'),
  ];
  return new Map(entries.map(([file, golden]) => [file, writeJson(golden)]));
}

function writeGoldens(outDir, generated) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const [file, text] of [...generated.entries()].sort()) {
    fs.writeFileSync(path.join(outDir, file), text);
  }
  for (const file of fs.readdirSync(outDir)) {
    if (file.endsWith('.json') && !generated.has(file)) fs.unlinkSync(path.join(outDir, file));
  }
}

function checkGoldens(outDir, generated) {
  const existing = fs.existsSync(outDir)
    ? fs.readdirSync(outDir).filter((file) => file.endsWith('.json')).sort()
    : [];
  const expected = [...generated.keys()].sort();
  const problems = [];
  if (JSON.stringify(existing) !== JSON.stringify(expected)) {
    problems.push(`golden file list differs: existing=${existing.join(',')} expected=${expected.join(',')}`);
  }
  for (const file of expected) {
    const target = path.join(outDir, file);
    if (!fs.existsSync(target)) continue;
    if (fs.readFileSync(target, 'utf8') !== generated.get(file)) problems.push(`${file} is stale`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const fixtures = path.resolve(args.fixtures);
  const generated = generateGoldens(fixtures);
  if (args.check) {
    checkGoldens(path.resolve(args.out), generated);
    console.log(`bridge goldens are current (${generated.size} files)`);
    return;
  }
  writeGoldens(path.resolve(args.out), generated);
  for (const [file, text] of [...generated.entries()].sort()) {
    console.log(`${file} ${sha256(Buffer.from(text))}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`golden.mjs: ${error.message}`);
  process.exit(1);
}
