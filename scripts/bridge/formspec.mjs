// XLSForm and REDCap data-dictionary parsing plus scalar conversion for
// the independent bridge golden generator. The shapes deliberately mirror
// the v1.2 bridge contract, but this implementation reads the platform
// formats directly and imports no epiora-bridge code.

import { cell, csvTable, findColumn, xlsxTables } from './tabular.mjs';

function baseField(name, sourceName, valueType, kind, label, extra = {}) {
  return {
    name,
    sourceName,
    groupPath: [],
    valueType,
    label: label ?? null,
    translations: {},
    choices: [],
    kind,
    form: null,
    sourceType: '',
    validation: null,
    system: false,
    ...extra,
  };
}

function languageCode(text) {
  const trimmed = text.trim();
  const open = trimmed.lastIndexOf('(');
  const close = trimmed.lastIndexOf(')');
  if (open >= 0 && close > open) return trimmed.slice(open + 1, close).trim().toLowerCase();
  return trimmed.toLowerCase();
}

function labelColumns(table) {
  return table.headers.flatMap((header, index) => {
    const lower = header.trim().toLowerCase();
    if (lower === 'label') return [[index, null]];
    if (lower.startsWith('label::')) return [[index, languageCode(lower.slice('label::'.length))]];
    return [];
  });
}

function rowLabels(table, row, columns, defaultLanguage) {
  let plain = null;
  let first = null;
  let defaultTranslation = null;
  const translations = {};
  for (const [column, language] of columns) {
    const value = cell(table, row, column).trim();
    if (!value) continue;
    if (first === null) first = value;
    if (language === null) plain = value;
    else if (language === defaultLanguage) defaultTranslation = value;
    else translations[language] = value;
  }
  return [plain ?? defaultTranslation ?? first, translations];
}

function column(table, name) {
  return table.headers.findIndex((h) => h.trim().toLowerCase() === name);
}

function parseSettings(table) {
  if (!table || table.rows.length === 0) return {};
  const get = (name) => {
    const c = column(table, name);
    const value = c >= 0 ? cell(table, 0, c).trim() : '';
    return value || null;
  };
  return {
    formId: get('form_id') || get('id_string'),
    version: get('version'),
    defaultLanguage: languageCode(get('default_language') || ''),
  };
}

function metadataType(sourceType) {
  switch (sourceType.toLowerCase()) {
    case 'start':
    case 'end':
      return 'date_time';
    case 'today':
      return 'date';
    case 'deviceid':
    case 'username':
    case 'email':
    case 'phonenumber':
    case 'phone_number':
    case 'audit':
    case 'simserial':
    case 'sim_serial':
    case 'subscriberid':
    case 'start-geopoint':
    case 'background-geopoint':
    case 'background-audio':
      return 'text';
    default:
      return null;
  }
}

function scalarType(sourceType) {
  const scalar = sourceType.toLowerCase();
  return metadataType(scalar) ?? ({
    integer: 'integer',
    int: 'integer',
    decimal: 'real',
    number: 'real',
    numeric: 'real',
    date: 'date',
    time: 'time',
    datetime: 'date_time',
  })[scalar] ?? 'text';
}

function makeXlsFields(sourceType, name, label, translations, choices, groupPath) {
  const [kindWordRaw, list = ''] = sourceType.split(/\s+/);
  const kindWord = kindWordRaw.toLowerCase();
  const base = (valueType, kind, sourceName = name) => baseField(name, sourceName, valueType, kind, label, {
    translations,
    sourceType: sourceType.trim(),
    groupPath: [...groupPath],
  });
  if ((kindWord === 'select_one' || kindWord === 'select_multiple') && !list) {
    throw new Error(`${kindWord} field ${name} has no choice list`);
  }
  if (kindWord === 'select_one') {
    const listChoices = choices.get(list);
    if (!listChoices?.length) throw new Error(`select_one field ${name} uses missing choice list ${list}`);
    const numeric = listChoices.every((c) => /^[+-]?\d+$/.test(c.code));
    return [{ ...base(numeric ? 'integer' : 'text', 'select_one'), choices: listChoices }];
  }
  if (kindWord === 'select_multiple') {
    const listChoices = choices.get(list);
    if (!listChoices?.length) throw new Error(`select_multiple field ${name} uses missing choice list ${list}`);
    const original = { ...base('text', 'select_multiple_original'), choices: listChoices };
    return [original, ...listChoices.map((choice) => ({
      ...baseField(`${name}__${choice.code}`, `${name}__${choice.code}`, 'boolean', 'select_multiple_choice', choice.label, {
        translations: choice.translations,
        sourceType: sourceType.trim(),
        groupPath: [...groupPath],
      }),
      choiceSource: name,
      choiceCode: choice.code,
    }))];
  }
  return [base(scalarType(kindWord), 'scalar')];
}

function parseChoices(table, settings) {
  const out = new Map();
  if (!table) return out;
  const listCol = column(table, 'list_name');
  const nameCol = column(table, 'name');
  if (listCol < 0 || nameCol < 0) throw new Error('choices sheet has no list_name/name column');
  const labels = labelColumns(table);
  for (let row = 0; row < table.rows.length; row += 1) {
    const list = cell(table, row, listCol).trim();
    const code = cell(table, row, nameCol).trim();
    if (!list && !code) continue;
    if (!list || !code) throw new Error('choices row must have both list_name and name');
    const [label, translations] = rowLabels(table, row, labels, settings.defaultLanguage);
    if (!out.has(list)) out.set(list, []);
    out.get(list).push({ code, label: label ?? code, translations });
  }
  return out;
}

export function parseXlsForm(bytes) {
  const tables = xlsxTables(bytes);
  const table = (name) => tables.find((t) => t.name.toLowerCase() === name);
  const survey = table('survey');
  if (!survey) throw new Error('workbook has no survey sheet');
  const settings = parseSettings(table('settings'));
  const choices = parseChoices(table('choices'), settings);
  const typeCol = column(survey, 'type');
  const nameCol = column(survey, 'name');
  if (typeCol < 0 || nameCol < 0) throw new Error('survey sheet has no type/name column');
  const rootName = settings.formId || 'main';
  const datasets = [{ name: rootName, parent: null, fields: [] }];
  const stack = [0];
  const groupStack = [];
  const labels = labelColumns(survey);
  for (let row = 0; row < survey.rows.length; row += 1) {
    const sourceType = cell(survey, row, typeCol).trim();
    if (!sourceType) continue;
    const name = cell(survey, row, nameCol).trim();
    const lower = sourceType.toLowerCase();
    if (['begin_repeat', 'begin repeat', 'begin-repeat'].includes(lower)) {
      if (!name) throw new Error('begin_repeat without a name');
      const parent = datasets[stack[stack.length - 1]].name;
      datasets.push({ name, parent, fields: [] });
      stack.push(datasets.length - 1);
      continue;
    }
    if (['end_repeat', 'end repeat', 'end-repeat'].includes(lower)) {
      if (stack.length <= 1) throw new Error('end_repeat outside a repeat');
      stack.pop();
      continue;
    }
    if (['begin_group', 'begin group', 'begin-group'].includes(lower)) {
      if (!name) throw new Error('begin_group without a name');
      groupStack.push(name);
      continue;
    }
    if (['end_group', 'end group', 'end-group'].includes(lower)) {
      if (groupStack.length === 0) throw new Error('end_group outside a group');
      groupStack.pop();
      continue;
    }
    if (!name) throw new Error(`${sourceType} row without a name`);
    const [label, translations] = rowLabels(survey, row, labels, settings.defaultLanguage);
    datasets[stack[stack.length - 1]].fields.push(
      ...makeXlsFields(sourceType, name, label, translations, choices, groupStack),
    );
  }
  if (stack.length !== 1) throw new Error('a repeat group is not closed');
  return { kind: 'xlsform', name: rootName, version: settings.version ?? null, datasets };
}

function alphanumeric(s) {
  return s.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function headerIndex(headers, wanted) {
  return headers.findIndex((h) => alphanumeric(h) === wanted);
}

function parseRedcapChoices(raw) {
  return raw.split('|').flatMap((piece) => {
    const trimmed = piece.trim();
    if (!trimmed) return [];
    const comma = trimmed.indexOf(',');
    const code = (comma >= 0 ? trimmed.slice(0, comma) : trimmed).trim();
    if (!code) return [];
    const label = (comma >= 0 ? trimmed.slice(comma + 1) : code).trim() || code;
    return [{ code, label, translations: {} }];
  });
}

function makeRedcapFields(name, fieldType, label, form, validation, choices) {
  const lower = fieldType.toLowerCase();
  const base = (fieldName, sourceName, valueType, kind, fieldLabel = label) => baseField(fieldName, sourceName, valueType, kind, fieldLabel, {
    form,
    validation,
    sourceType: lower,
  });
  if (lower === 'checkbox') {
    const original = { ...base(name, '', 'text', 'select_multiple_original'), choices };
    return [original, ...choices.map((choice) => ({
      ...base(`${name}___${choice.code}`, `${name}___${choice.code}`, 'boolean', 'select_multiple_choice', choice.label),
      choiceSource: name,
      choiceCode: choice.code,
    }))];
  }
  if (lower === 'radio' || lower === 'dropdown') {
    const numeric = choices.every((c) => /^[+-]?\d+$/.test(c.code));
    return [{ ...base(name, name, numeric ? 'integer' : 'text', 'select_one'), choices }];
  }
  if (lower === 'yesno' || lower === 'truefalse') return [base(name, name, 'boolean', 'scalar')];
  const validationType = validation || '';
  const valueType = validationType.startsWith('date_') ? 'date'
    : validationType.startsWith('datetime_') ? 'date_time'
      : validationType === 'time' || validationType === 'time_hh_mm_ss' ? 'time'
        : validationType === 'integer' ? 'integer'
          : validationType === 'number' ? 'real'
            : 'text';
  return [base(name, name, valueType, 'scalar')];
}

export function parseRedcapDictionary(bytes) {
  const table = csvTable('dictionary', bytes, ',');
  const nameCol = headerIndex(table.headers, 'variablefieldname');
  const formCol = headerIndex(table.headers, 'formname');
  const typeCol = headerIndex(table.headers, 'fieldtype');
  const labelCol = headerIndex(table.headers, 'fieldlabel');
  const choicesCol = headerIndex(table.headers, 'choicescalculationsorsliderlabels');
  const validationCol = headerIndex(table.headers, 'textvalidationtypeorshowslidernumber');
  if (nameCol < 0 || typeCol < 0) throw new Error('REDCap dictionary misses required columns');
  const fields = [];
  for (let row = 0; row < table.rows.length; row += 1) {
    const name = cell(table, row, nameCol).trim();
    if (!name) continue;
    const type = cell(table, row, typeCol).trim();
    if (!type) throw new Error(`field ${name} has no field type`);
    const label = labelCol >= 0 ? cell(table, row, labelCol).trim() || null : null;
    const form = formCol >= 0 ? cell(table, row, formCol).trim() || null : null;
    const validation = validationCol >= 0 ? cell(table, row, validationCol).trim() || null : null;
    const choices = choicesCol >= 0 ? parseRedcapChoices(cell(table, row, choicesCol)) : [];
    fields.push(...makeRedcapFields(name, type, label, form, validation, choices));
  }
  if (fields.length === 0) throw new Error('REDCap dictionary has no fields');
  return {
    kind: 'redcap_dictionary',
    name: 'redcap',
    version: null,
    datasets: [{ name: 'redcap', parent: null, fields }],
  };
}

export function systemField(name, valueType) {
  return baseField(name, name, valueType, 'system', name, { system: true, sourceType: 'system' });
}

export function choiceLabelValue(code, valueType) {
  if (valueType === 'integer' && /^[+-]?\d+$/.test(code)) return { type: 'integer', value: Number(code) };
  if (valueType === 'text') return { type: 'text', value: code };
  return null;
}

export { cell, findColumn };
