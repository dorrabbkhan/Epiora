// Independent REDCap raw-export mapping for the bridge goldens.

import { cell, csvTable, findColumn } from './tabular.mjs';
import { systemField } from './formspec.mjs';
import { accountColumn, allRows, buildDataset, columnValues, emptyReport, pushReport } from './dataset-build.mjs';

function truthy(s) {
  return ['1', 'true', 'yes', 'checked'].includes(s.trim().toLowerCase());
}

function armFromEvent(event) {
  const index = event.lastIndexOf('_arm_');
  return index >= 0 ? event.slice(index + 1) : '';
}

function redcapSystemType(header) {
  const lower = header.toLowerCase();
  if (lower.endsWith('_timestamp')) return 'date_time';
  if (lower === 'redcap_repeat_instance' || lower.endsWith('_complete')) return 'integer';
  return 'text';
}

function redcapSystemColumn(header, instruments) {
  const lower = header.toLowerCase();
  if (['redcap_event_name', 'redcap_arm', 'redcap_repeat_instrument', 'redcap_repeat_instance', 'redcap_data_access_group', 'redcap_survey_identifier'].includes(lower)) return true;
  return [...instruments].some((instrument) => lower === `${instrument.toLowerCase()}_complete` || lower === `${instrument.toLowerCase()}_timestamp`);
}

function redcapFieldCells(field, table, rows, allFields) {
  if (field.kind !== 'select_multiple_original') {
    const column = findColumn(table, field.sourceName);
    return column === undefined ? rows.map(() => null) : columnValues(table, column, rows);
  }
  const choices = allFields.filter((candidate) => candidate.kind === 'select_multiple_choice' && candidate.choiceSource === field.name);
  const found = choices.some((choice) => findColumn(table, choice.sourceName) !== undefined);
  return rows.map((row) => {
    const checked = [];
    for (const choice of choices) {
      const column = findColumn(table, choice.sourceName);
      if (column !== undefined && truthy(cell(table, row, column))) checked.push(choice.choiceCode);
    }
    return found ? checked.join(' ') : null;
  });
}

function cover(coverage, table, index, action, target, dataset) {
  if (!coverage.has(index)) coverage.set(index, []);
  const actions = coverage.get(index);
  if (!actions.some((item) => item.action === action && item.target === target)) actions.push({ action, target, dataset });
}

function redcapDataset(name, rows, fields, table, ctx, allFields, recordSourceColumn, report, coverage) {
  const sourceHeader = table.headers[recordSourceColumn];
  const sourceField = allFields.find((field) => field.name === sourceHeader);
  const builds = [{
    field: {
      ...systemField('record_id', 'text'),
      sourceName: sourceHeader,
      label: sourceField?.label || 'record_id',
    },
    cells: columnValues(table, recordSourceColumn, rows),
  }];
  cover(coverage, table, recordSourceColumn, sourceHeader === 'record_id' ? 'record_key' : 'renamed_to_record_key', 'record_id', name);
  if (ctx.eventCol !== undefined) {
    builds.push({ field: systemField('redcap_event_name', 'text'), cells: columnValues(table, ctx.eventCol, rows) });
    cover(coverage, table, ctx.eventCol, 'system_column', 'redcap_event_name', name);
    const armCells = ctx.armCol !== undefined
      ? columnValues(table, ctx.armCol, rows)
      : rows.map((row) => armFromEvent(cell(table, row, ctx.eventCol)));
    builds.push({ field: systemField('redcap_arm', 'text'), cells: armCells });
    if (ctx.armCol !== undefined) cover(coverage, table, ctx.armCol, 'system_column', 'redcap_arm', name);
  }
  const instruments = new Set(allFields.map((field) => field.form).filter(Boolean));
  const emitted = new Set(['record_id', sourceHeader.toLowerCase()]);
  if (ctx.eventCol !== undefined) {
    emitted.add('redcap_event_name');
    emitted.add('redcap_arm');
  }
  for (const [index, header] of table.headers.entries()) {
    const lower = header.toLowerCase();
    if (emitted.has(lower) || !redcapSystemColumn(header, instruments)) continue;
    emitted.add(lower);
    builds.push({ field: systemField(header, redcapSystemType(header)), cells: columnValues(table, index, rows) });
    cover(coverage, table, index, 'system_column', header, name);
  }
  for (const field of fields) {
    if (field.name === 'record_id' || field.name === sourceHeader) continue;
    builds.push({ field, cells: redcapFieldCells(field, table, rows, allFields) });
    if (field.kind === 'select_multiple_choice') {
      const column = findColumn(table, field.sourceName);
      if (column !== undefined) cover(coverage, table, column, 'checkbox_detail', field.name, name);
    } else {
      const column = findColumn(table, field.sourceName);
      if (column !== undefined) cover(coverage, table, column, 'form_field', field.name, name);
    }
  }
  return buildDataset(name, builds, report);
}

function reportMissingRedcapFields(report, table, fields, repeatForms) {
  for (const field of fields) {
    if (field.kind === 'select_multiple_original') continue;
    if (field.sourceName && findColumn(table, field.sourceName) === undefined) {
      const dataset = field.form && repeatForms.has(field.form) ? field.form : 'redcap';
      pushReport(report, 'missing_field', dataset, field.name, 'dictionary field has no matching raw-export column');
    }
  }
}

export function mapRedcapExport(form, bytes) {
  const table = csvTable('redcap', bytes, ',');
  const report = emptyReport();
  const coverage = new Map();
  const allFields = form.datasets[0]?.fields ?? [];
  if (allFields.length === 0) throw new Error('REDCap dictionary has no fields');
  const recordSourceName = table.headers.includes('record_id') ? 'record_id' : allFields[0].name;
  const recordSourceColumn = findColumn(table, recordSourceName);
  if (recordSourceColumn === undefined) throw new Error(`raw export has no ${recordSourceName} column`);
  if (recordSourceName !== 'record_id') {
    pushReport(report, 'renamed_field', 'redcap', recordSourceName, 'canonical REDCap record identifier renamed to record_id');
  }
  const ctx = {
    eventCol: findColumn(table, 'redcap_event_name'),
    armCol: findColumn(table, 'redcap_arm'),
    instrumentCol: findColumn(table, 'redcap_repeat_instrument'),
    instanceCol: findColumn(table, 'redcap_repeat_instance'),
  };
  const rows = allRows(table);
  const rootRows = [];
  const children = new Map();
  for (const row of rows) {
    const instrument = ctx.instrumentCol === undefined ? '' : cell(table, row, ctx.instrumentCol);
    const instance = ctx.instanceCol === undefined ? '' : cell(table, row, ctx.instanceCol);
    if (instrument) {
      const key = `${instrument}\tinstrument`;
      if (!children.has(key)) children.set(key, { name: instrument, instrument: true, rows: [] });
      children.get(key).rows.push(row);
    } else if (instance) {
      const event = ctx.eventCol === undefined ? '' : cell(table, row, ctx.eventCol);
      const name = event ? `${event}_repeating` : 'repeating_event';
      const key = `${name}\tevent`;
      if (!children.has(key)) children.set(key, { name, instrument: false, rows: [] });
      children.get(key).rows.push(row);
    } else rootRows.push(row);
  }
  const repeatForms = new Set([...children.values()].filter((c) => c.instrument).map((c) => c.name));
  const nonrepeatingRepeatForms = new Set([...repeatForms].filter((formName) => (
    allFields.filter((field) => field.form === formName).some((field) => {
      const column = findColumn(table, field.sourceName);
      return column !== undefined && rootRows.some((row) => cell(table, row, column) !== '');
    })
  )));
  const rootFields = allFields.filter((field) => (
    field.name !== 'record_id' && field.name !== recordSourceName && (!field.form || !repeatForms.has(field.form) || nonrepeatingRepeatForms.has(field.form))
  ));
  const datasets = [redcapDataset('redcap', rootRows, rootFields, table, ctx, allFields, recordSourceColumn, report, coverage)];
  if (ctx.eventCol !== undefined) pushReport(report, 'shape', 'redcap', 'redcap', 'longitudinal export kept long with redcap_event_name');
  const links = [];
  const parentKey = ctx.eventCol === undefined ? ['record_id'] : ['record_id', 'redcap_event_name'];
  for (const child of [...children.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const childFields = child.instrument
      ? allFields.filter((field) => field.name !== 'record_id' && field.name !== recordSourceName && field.form === child.name)
      : allFields.filter((field) => field.name !== 'record_id' && field.name !== recordSourceName);
    datasets.push(redcapDataset(child.name, child.rows, childFields, table, ctx, allFields, recordSourceColumn, report, coverage));
    links.push({
      parent: 'redcap',
      child: child.name,
      parent_key: parentKey,
      child_key: parentKey,
      kind: child.instrument ? 'repeating_instrument' : 'repeating_event',
    });
    pushReport(report, 'shape', child.name, child.name, child.instrument ? 'repeating instrument emitted as child dataset' : 'repeating event emitted as child dataset');
  }
  reportMissingRedcapFields(report, table, allFields, repeatForms);
  for (const [index, header] of table.headers.entries()) {
    const actions = coverage.get(index) || [];
    for (const action of actions) accountColumn(report, 'data.csv', action.dataset || 'redcap', header, action.action, action.target);
    if (actions.length === 0) {
      accountColumn(report, 'data.csv', 'redcap', header, 'unmapped_column', null);
      pushReport(report, 'unmapped_column', 'redcap', header, 'raw-export column has no dictionary or system mapping');
    }
  }
  return {
    datasets,
    links,
    key: {
      record: 'record_id',
      event: ctx.eventCol === undefined ? null : 'redcap_event_name',
      instance: ctx.instanceCol === undefined ? null : 'redcap_repeat_instance',
    },
    report,
  };
}
