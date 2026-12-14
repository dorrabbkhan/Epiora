import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { cell, csvTable, findColumn, unzipEntries, xlsxTables, zipTables, zipWrite } from './tabular.mjs';
import { parseRedcapDictionary, parseXlsForm } from './formspec.mjs';
import { createRedactor } from './redact.mjs';
import { validateRedcapLayout } from './redcap-layout.mjs';
import { redactXlsxPayload } from './archive-redact.mjs';
import { mapXlsExport } from './map-xls.mjs';
import { buildDataset, emptyReport } from './dataset-build.mjs';

function xmlEscape(s) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function workbookXml(sheets) {
  const entries = [];
  const workbookSheets = [];
  const rels = [];
  const types = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
  ];
  sheets.forEach(([name, rows], index) => {
    const n = index + 1;
    types.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    workbookSheets.push(`<sheet name="${xmlEscape(name)}" sheetId="${n}" r:id="rId${n}"/>`);
    rels.push(`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`);
    const rowXml = rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
      const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
      if (typeof cell === 'number') return `<c r="${ref}" s="1"><v>${cell}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(cell)}</t></is></c>`;
    }).join('')}</row>`).join('');
    entries.push([`xl/worksheets/sheet${n}.xml`, Buffer.from(`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${rowXml}</sheetData></worksheet>`)]);
  });
  types.push('</Types>');
  entries.push(['[Content_Types].xml', Buffer.from(types.join(''))]);
  entries.push(['_rels/.rels', Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')]);
  entries.push(['xl/workbook.xml', Buffer.from(`<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets.join('')}</sheets></workbook>`)]);
  entries.push(['xl/_rels/workbook.xml.rels', Buffer.from(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`)]);
  entries.push(['xl/styles.xml', Buffer.from('<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>')]);
  return zipWrite(entries);
}


function recordedJsonFiles() {
  const recordings = [];
  for (const platform of ['kobo', 'odk']) {
    const stack = [path.resolve('fixtures/bridge', platform)];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(file);
        else if (entry.isFile() && path.basename(dir) === 'recorded' && entry.name.endsWith('.json')) recordings.push(file);
      }
    }
  }
  return recordings;
}

function walkJson(value, visit, key = '', trail = []) {
  visit(value, key, trail);
  if (Array.isArray(value)) value.forEach((item, index) => walkJson(item, visit, key, [...trail, index]));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([childKey, child]) => walkJson(child, visit, childKey, [...trail, childKey]));
}

test('csv parser preserves quoted whitespace, commas and empty cells', () => {
  const table = csvTable('x', Buffer.from('name,notes,missing\n"  Ada  ","a,b",\n'));
  assert.deepEqual(table.headers, ['name', 'notes', 'missing']);
  assert.deepEqual(table.rows, [['  Ada  ', 'a,b', '']]);
});

test('xlsx parser reads inline strings and date-formatted serials', () => {
  const bytes = workbookXml([['survey', [['type', 'when'], ['text', 45293]]]]);
  const [table] = xlsxTables(bytes);
  assert.equal(table.name, 'survey');
  assert.deepEqual(table.headers, ['type', 'when']);
  assert.deepEqual(table.rows, [['text', '2024-01-02']]);
});

test('recorded server XLSForm downloads parse with their platform id_string', () => {
  for (const [file, expected] of [
    ['fixtures/bridge/kobo/epiora_bridge_kobo/recorded/form-xlsx.json', 'epiora_bridge_kobo'],
    ['fixtures/bridge/odk/epiora_bridge_odk/recorded/form-xlsx.json', 'epiora_bridge_odk'],
  ]) {
    const recorded = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
    const form = parseXlsForm(Buffer.from(recorded.body.data, 'base64'));
    assert.equal(form.name, expected, file);
    assert.ok(form.datasets.some((dataset) => dataset.parent), `${file} repeat dataset`);
  }
});

test('REDCap dictionary parser expands checkbox choices and validation types', () => {
  const csv = Buffer.from(
    'Variable / Field Name,Form Name,Field Type,Field Label,"Choices, Calculations, OR Slider Labels",Text Validation Type OR Show Slider Number\n' +
    'record_id,form_1,text,Record ID,,\n' +
    'symptoms,form_1,checkbox,Symptoms,"1, Fever | 2, Cough",\n' +
    'visit,form_1,text,Visit,,date_mdy\n'
  );
  const form = parseRedcapDictionary(csv);
  const symptoms = form.datasets[0].fields.find((f) => f.name === 'symptoms');
  assert.equal(symptoms.kind, 'select_multiple_original');
  assert.deepEqual(symptoms.choices.map((c) => c.code), ['1', '2']);
  assert.equal(form.datasets[0].fields.find((f) => f.name === 'symptoms___1').valueType, 'boolean');
  assert.equal(form.datasets[0].fields.find((f) => f.name === 'visit').valueType, 'date');
});

test('pinned REDCap files satisfy the raw-export layout validation', () => {
  const projects = {
    'validation-types-1': ['dictionary.csv', 'data.csv', 'project.xml'],
    longitudinal: ['arm.csv', 'event.csv', 'dictionary.csv', 'data.csv'],
    'longitudinal-with-repeating-instrument': ['dictionary.csv', 'data.csv'],
  };
  for (const [project, names] of Object.entries(projects)) {
    const files = Object.fromEntries(names.map((name) => [
      name,
      fs.readFileSync(path.resolve('fixtures/bridge/redcap', project, name)),
    ]));
    assert.doesNotThrow(() => validateRedcapLayout(project, files), project);
  }
});

test('xlsx payload redaction collects person columns and rezips redacted XML members', () => {
  const redactor = createRedactor({ secrets: ['secret-token'] });
  const workbookEntries = unzipEntries(workbookXml([['data', [
    ['SubmitterName', 'token', 'contact'],
    ['Unique Submitter Person', 'secret-token', 'person@example.org'],
  ]]])).map((entry) => [entry.name, entry.data]);
  workbookEntries.push(['xl/media/blob.bin', Buffer.from('binary')]);
  const output = redactXlsxPayload(zipWrite(workbookEntries), redactor);
  const entries = new Map(unzipEntries(output).map((entry) => [entry.name, entry.data.toString('utf8')]));
  const sheet = entries.get('xl/worksheets/sheet1.xml');
  assert.ok(sheet.includes('<redacted-person>'));
  assert.ok(sheet.includes('<redacted-secret>'));
  assert.ok(sheet.includes('<redacted-email>'));
  assert.equal(entries.get('xl/media/blob.bin'), 'binary');
});

test('Kobo form versions differ exactly by distance_km and the rash choice fields', () => {
  const [v1, v2] = ['kobo_v1.xlsx', 'kobo_v2.xlsx'].map((file) => parseXlsForm(
    fs.readFileSync(path.resolve('fixtures/bridge/kobo/epiora_bridge_kobo', file)),
  ));
  const added = [];
  for (const dataset of v2.datasets) {
    const before = new Set(v1.datasets.find((candidate) => candidate.name === dataset.name)?.fields.map((field) => field.name) || []);
    added.push(...dataset.fields.filter((field) => !before.has(field.name)).map((field) => field.name));
  }
  assert.deepEqual(added, ['distance_km', 'symptoms__rash', 'member_symptoms__rash']);
});

test('typed dataset construction counts non-empty invalid values as coerced', () => {
  const field = {
    name: 'n',
    sourceName: 'n',
    groupPath: [],
    valueType: 'integer',
    label: 'N',
    translations: {},
    choices: [],
    kind: 'scalar',
    form: null,
    sourceType: 'integer',
    validation: null,
    system: false,
  };
  const report = emptyReport();
  const dataset = buildDataset('root', [{ field, cells: ['1', 'not-an-integer', ''] }], report);
  assert.deepEqual(dataset.columns[0].values, [1, null, null]);
  assert.deepEqual(report.entries, [{
    kind: 'coerced_values',
    dataset: 'root',
    item: 'n',
    message: '1 non-missing values coerced to missing',
  }]);
});

test('version-aware select-multiple choices are missing before their version introduces them', () => {
  const base = (name, valueType, kind, extra = {}) => ({
    name,
    sourceName: name,
    groupPath: [],
    valueType,
    label: name,
    translations: {},
    choices: [],
    kind,
    form: null,
    sourceType: 'test',
    validation: null,
    system: false,
    ...extra,
  });
  const form = {
    datasets: [{
      name: 'main',
      parent: null,
      fields: [
        base('distance_km', 'real', 'scalar'),
        base('symptoms', 'text', 'select_multiple_original'),
        base('symptoms__fever', 'boolean', 'select_multiple_choice', { choiceSource: 'symptoms', choiceCode: 'fever' }),
        base('symptoms__rash', 'boolean', 'select_multiple_choice', { choiceSource: 'symptoms', choiceCode: 'rash' }),
      ],
    }],
  };
  const csv = Buffer.from([
    '_uuid,__version__,distance_km,symptoms,symptoms/fever,symptoms/rash',
    'u1,v1,,fever,1,',
    'u2,v2,5,rash,0,1',
    'u3,v2,6,,0,0',
    '',
  ].join('\n'));
  const mapped = mapXlsExport(form, { format: 'csv', bytes: csv }, {
    platform: 'kobo',
    fieldAvailable: (dataset, field, version) => (version === 'v1' ? !['distance_km', 'symptoms__rash'].includes(field) : true),
  });
  const root = mapped.datasets[0];
  assert.deepEqual(root.columns.find((column) => column.name === 'distance_km').values, [null, 5, 6]);
  assert.deepEqual(root.columns.find((column) => column.name === 'symptoms__rash').values, [null, true, false]);
  for (const item of ['distance_km', 'symptoms__rash']) {
    assert.ok(mapped.report.entries.some((entry) => entry.kind === 'version_difference' && entry.item === item), item);
  }
});

test('repeat child keys resolve to parent rows in every platform export', () => {
  const koboTables = xlsxTables(fs.readFileSync(path.resolve('fixtures/bridge/kobo/epiora_bridge_kobo/export.xlsx')));
  const koboRoot = koboTables[0];
  const koboChild = koboTables.find((table) => table.name === 'members');
  const koboParentKeys = new Set(koboRoot.rows.map((_, row) => cell(koboRoot, row, findColumn(koboRoot, '_index'))));
  for (let row = 0; row < koboChild.rows.length; row += 1) {
    assert.ok(koboParentKeys.has(cell(koboChild, row, findColumn(koboChild, '_parent_index'))), `kobo child row ${row + 2}`);
  }

  const odkTables = zipTables(fs.readFileSync(path.resolve('fixtures/bridge/odk/epiora_bridge_odk/submissions.csv.zip')));
  const odkRoot = odkTables.find((table) => table.name === 'epiora_bridge_odk');
  const odkChild = odkTables.find((table) => table.name === 'epiora_bridge_odk-members');
  const odkParentKeys = new Set(odkRoot.rows.map((_, row) => cell(odkRoot, row, findColumn(odkRoot, 'KEY'))));
  for (let row = 0; row < odkChild.rows.length; row += 1) {
    assert.ok(odkParentKeys.has(cell(odkChild, row, findColumn(odkChild, 'PARENT_KEY'))), `odk child row ${row + 2}`);
  }

  const redcap = csvTable('data', fs.readFileSync(path.resolve('fixtures/bridge/redcap/longitudinal-with-repeating-instrument/data.csv')), ',');
  const recordCol = findColumn(redcap, 'record_id');
  const eventCol = findColumn(redcap, 'redcap_event_name');
  const instrumentCol = findColumn(redcap, 'redcap_repeat_instrument');
  const instanceCol = findColumn(redcap, 'redcap_repeat_instance');
  const pair = (row) => `${cell(redcap, row, recordCol)}\t${cell(redcap, row, eventCol)}`;
  const rootPairs = new Set();
  const childPairs = [];
  for (let row = 0; row < redcap.rows.length; row += 1) {
    if (cell(redcap, row, instrumentCol) || cell(redcap, row, instanceCol)) childPairs.push(pair(row));
    else rootPairs.add(pair(row));
  }
  assert.equal(rootPairs.size, 231);
  assert.equal(childPairs.length, 924 + 693);
  for (const childPair of childPairs) assert.ok(rootPairs.has(childPair), childPair);
});

test('bridge golden contract covers every required project shape', () => {
  const dir = path.resolve('fixtures/bridge/golden');
  const expected = [
    'kobo-epiora_bridge_kobo.json',
    'odk-epiora_bridge_odk.json',
    'redcap-longitudinal-with-repeating-instrument.json',
    'redcap-longitudinal.json',
    'redcap-validation-types-1.json',
  ];
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(), expected);
  for (const file of expected) {
    const golden = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.equal(golden.format, 1, file);
    assert.ok(Array.isArray(golden.report?.entries), `${file}: report entries`);
    assert.ok(Array.isArray(golden.report?.columns), `${file}: report column accounting`);
    assert.equal(golden.report.entries.some((entry) => entry.kind === 'unmapped_column'), false, `${file}: unmapped columns`);
    assert.ok(Array.isArray(golden.datasets) && golden.datasets.length > 0, file);
    for (const dataset of golden.datasets) {
      assert.ok(Array.isArray(dataset.schema) && dataset.schema.length > 0, `${file}:${dataset.name}`);
      assert.equal(typeof dataset.labels, 'object', `${file}:${dataset.name}`);
      assert.equal(typeof dataset.value_labels, 'object', `${file}:${dataset.name}`);
      assert.ok(Array.isArray(dataset.links), `${file}:${dataset.name}`);
      assert.ok(Number.isInteger(dataset.row_count) && dataset.row_count > 0, `${file}:${dataset.name}`);
      assert.match(dataset.content_hash, /^[0-9a-f]{64}$/, `${file}:${dataset.name}`);
    }
  }
  const kobo = JSON.parse(fs.readFileSync(path.join(dir, 'kobo-epiora_bridge_kobo.json'), 'utf8'));
  assert.ok(kobo.links.some((l) => l.child === 'members' && l.kind === 'repeat_group'
    && l.parent_key.join('/') === '_index' && l.child_key.join('/') === '_parent_index'));
  const koboRoot = kobo.datasets.find((dataset) => dataset.name === 'epiora_bridge_kobo');
  assert.equal(koboRoot.labels.household_id, 'Household ID');
  assert.equal(koboRoot.label_translations.household_id.fr, 'Identifiant du ménage');
  assert.equal(koboRoot.value_labels.symptoms.rash, 'Rash');
  for (const item of ['distance_km', 'symptoms__rash', 'member_symptoms__rash']) {
    assert.ok(kobo.report.entries.some((entry) => entry.kind === 'version_difference' && entry.item === item), item);
  }
  const odk = JSON.parse(fs.readFileSync(path.join(dir, 'odk-epiora_bridge_odk.json'), 'utf8'));
  assert.ok(odk.links.some((l) => l.child === 'members' && l.kind === 'repeat_group'
    && l.parent_key.join('/') === 'KEY' && l.child_key.join('/') === 'PARENT_KEY'));
  assert.ok(odk.report.entries.some((entry) => entry.kind === 'renamed_field' && entry.item === 'meta-instanceID'));
  const odkRoot = odk.datasets.find((dataset) => dataset.name === 'epiora_bridge_odk');
  assert.ok(odkRoot.schema.some((field) => field.name === 'instanceID'));
  assert.ok(odkRoot.schema.some((field) => field.name === 'meta-instanceID' && field.kind === 'system'));
  const koboMembers = kobo.datasets.find((dataset) => dataset.name === 'members');
  assert.ok(koboMembers.schema.some((field) => field.name === '_uuid'));
  assert.ok(koboMembers.schema.some((field) => field.name === '_submission__uuid' && field.kind === 'system'));
  const longitudinal = JSON.parse(fs.readFileSync(path.join(dir, 'redcap-longitudinal.json'), 'utf8'));
  assert.ok(longitudinal.report.entries.some((entry) => entry.kind === 'renamed_field' && entry.item === 'study_id'));
  const longitudinalKey = longitudinal.datasets[0].schema[0];
  assert.equal(longitudinalKey.name, 'record_id');
  assert.equal(longitudinalKey.source, 'study_id');
  assert.equal(longitudinalKey.kind, 'system');
  const repeating = JSON.parse(fs.readFileSync(path.join(dir, 'redcap-longitudinal-with-repeating-instrument.json'), 'utf8'));
  for (const child of ['laboratory', 'medication']) {
    assert.ok(repeating.links.some((l) => l.child === child && l.kind === 'repeating_instrument'
      && l.parent_key.join('/') === 'record_id/redcap_event_name' && l.child_key.join('/') === 'record_id/redcap_event_name'), child);
  }
});

test('recorded fixtures contain no raw submitter ids', () => {
  const offenders = [];
  const check = (value, label) => {
    if (typeof value === 'number' || (typeof value === 'string' && !/^<redacted-submitter-id-\d+>$/.test(value))) offenders.push(label);
  };
  for (const file of recordedJsonFiles()) {
    walkJson(JSON.parse(fs.readFileSync(file, 'utf8')), (value, key, trail) => {
      if (key.toLowerCase() === 'submitterid') check(value, `${file}:${trail.join('.')}`);
    });
  }
  const zips = [fs.readFileSync(path.resolve('fixtures/bridge/odk/epiora_bridge_odk/submissions.csv.zip'))];
  const recordedZip = JSON.parse(fs.readFileSync(path.resolve('fixtures/bridge/odk/epiora_bridge_odk/recorded/submissions-csv-zip.json'), 'utf8'));
  zips.push(Buffer.from(recordedZip.body.data, 'base64'));
  let columns = 0;
  for (const [zipIndex, bytes] of zips.entries()) {
    for (const table of zipTables(bytes)) {
      const index = table.headers.findIndex((header) => header.toLowerCase() === 'submitterid');
      if (index < 0) continue;
      columns += 1;
      table.rows.forEach((_, row) => check(cell(table, row, index), `zip${zipIndex}:${table.name} row ${row + 2}`));
    }
  }
  assert.ok(columns >= 2, 'SubmitterID columns were not found in both zip copies');
  assert.deepEqual(offenders, []);
});

test('recorded files contain no live webform capability identifiers', () => {
  const offenders = [];
  for (const file of recordedJsonFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    walkJson(JSON.parse(text), (value, key, trail) => {
      const normalized = key.toLowerCase().replaceAll('_', '');
      const inDeploymentLinks = trail.some((part) => String(part).toLowerCase() === 'deployment__links');
      if (['enketoid', 'enketoonceid'].includes(normalized) && value !== '<redacted-secret>') offenders.push(`${file}:${trail.join('.')}`);
      if (inDeploymentLinks && typeof value === 'string' && value !== '<redacted-secret>') offenders.push(`${file}:${trail.join('.')}`);
    });
    for (const match of text.match(/https:\/\/<redacted-host>\/(?:single|x|preview)\/[^"\\\s]+/g) || []) {
      offenders.push(`${file}:${match}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('recorded API responses contain no plaintext hostnames, emails or secret fields', () => {
  const recordings = recordedJsonFiles();
  assert.ok(recordings.length > 0, 'no recorded responses found');
  for (const file of recordings) {
    const text = fs.readFileSync(file, 'utf8');
    const plaintextSecretFields = [];
    const plaintextEmails = [];
    const walk = (value, key = '') => {
      if (typeof value === 'string' && /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(value)) plaintextEmails.push(value);
      if (['token', 'csrf', 'password', 'authorization', 'access_token', 'refresh_token'].includes(key.toLowerCase())
        && value !== '<redacted-secret>') plaintextSecretFields.push(key);
      if (Array.isArray(value)) value.forEach((item) => walk(item, key));
      else if (value && typeof value === 'object') Object.entries(value).forEach(([childKey, child]) => walk(child, childKey));
    };
    walk(JSON.parse(text));
    assert.deepEqual(plaintextEmails, [], `${file} contains an email`);
    assert.deepEqual(plaintextSecretFields, [], `${file} contains an unredacted secret field`);
    for (const url of text.match(/https:\/\/[^"\\\s]+/g) || []) {
      assert.ok(url.startsWith('https://<redacted-host>'), `${file} contains unredacted URL ${url}`);
    }
  }
});
