// Independent XLSForm-platform export mapping for the bridge goldens.

import { cell, csvTable, findColumn, normalise, xlsxTables, zipTables } from './tabular.mjs';
import { systemField } from './formspec.mjs';
import { accountColumn, allRows, buildDataset, columnValues, emptyReport, pushReport } from './dataset-build.mjs';

function tableIndex(tables, name, root = false) {
  const wanted = normalise(name);
  const exact = tables.findIndex((t) => normalise(t.name) === wanted || normalise(t.name.split(/[/\\]/).pop()) === wanted);
  if (exact >= 0) return exact;
  return root && tables.length > 0 ? 0 : -1;
}

function childTableIndex(tables, name, rootName) {
  const direct = tableIndex(tables, name, false);
  if (direct >= 0) return direct;
  const prefixed = `${normalise(rootName)}_${normalise(name)}`;
  return tables.findIndex((t) => normalise(t.name.split(/[/\\]/).pop()) === prefixed);
}

function fieldColumn(table, field) {
  const direct = findColumn(table, field.sourceName);
  if (direct !== undefined) return direct;
  if (!field.groupPath?.length || !field.sourceName.trim()) return undefined;
  const slash = `${field.groupPath.join('/')}/${field.sourceName}`;
  const dash = `${field.groupPath.join('-')}-${field.sourceName}`;
  let index = table.headers.findIndex((h) => h === slash || h === dash);
  if (index >= 0) return index;
  const wanted = normalise(slash);
  index = table.headers.findIndex((h) => normalise(h) === wanted);
  return index >= 0 ? index : undefined;
}

function isSystemHeader(header) {
  const normalised = normalise(header);
  return header.startsWith('_') || [
    'instanceid', 'meta_instanceid', 'rootuuid', 'meta_rootuuid', 'key', 'parent_key',
    'start', 'end', 'today', 'deviceid', 'subscriberid', 'simserial', 'phonenumber',
    'username', 'submissiondate', 'submitterid', 'submittername', 'attachmentspresent',
    'attachmentsexpected', 'reviewstate', 'status', 'formversion', 'edits',
  ].includes(normalised);
}

function systemType(header) {
  const lower = header.toLowerCase();
  if (['start', 'end'].includes(lower)) return 'date_time';
  if (lower === 'today') return 'date';
  if (lower.includes('time') || lower === 'submissiondate' || lower.endsWith('timestamp')) return 'date_time';
  if (['_id', '_index', '_parent_index', 'attachmentspresent', 'attachmentsexpected', 'edits'].includes(lower)) return 'integer';
  return 'text';
}

function keyColumn(platform, table) {
  const candidates = platform === 'kobo' ? ['_uuid'] : ['instanceID', 'meta/instanceID', 'meta_instanceID', 'KEY'];
  for (const candidate of candidates) {
    const column = findColumn(table, candidate);
    if (column !== undefined) {
      return { canonical: platform === 'kobo' ? '_uuid' : 'instanceID', sourceColumn: column };
    }
  }
  throw new Error(`${platform} export root table has no record key column`);
}

function repeatLink(table, parentTable, platform) {
  const rows = allRows(table);
  if (platform === 'odk') {
    const parent = findColumn(table, 'PARENT_KEY');
    if (parent !== undefined) {
      const parentKeyColumn = findColumn(parentTable, 'KEY');
      const parentKey = parentKeyColumn === undefined ? 'instanceID' : parentTable.headers[parentKeyColumn];
      return { parentKey, childKey: table.headers[parent], keyValues: columnValues(table, parent, rows) };
    }
  }
  const parentIndex = findColumn(table, '_parent_index');
  if (parentIndex !== undefined) {
    const parentKeyColumn = findColumn(parentTable, '_index');
    if (parentKeyColumn === undefined) throw new Error(`parent table ${parentTable.name} has no _index column`);
    return { parentKey: parentTable.headers[parentKeyColumn], childKey: table.headers[parentIndex], keyValues: columnValues(table, parentIndex, rows) };
  }
  for (const candidate of ['_parent_uuid', '_submission__uuid', '_parent_key']) {
    const column = findColumn(table, candidate);
    if (column !== undefined) return { parentKey: '_uuid', childKey: table.headers[column], keyValues: columnValues(table, column, rows) };
  }
  if (rows.length === 0) {
    return platform === 'odk'
      ? { parentKey: 'KEY', childKey: 'PARENT_KEY', keyValues: [] }
      : { parentKey: '_uuid', childKey: '_parent_uuid', keyValues: [] };
  }
  throw new Error(`repeat table ${table.name} has no parent key column`);
}

function deriveRecordKeys(childForeignKeys, parentLinkKeys, parentRecordKeys) {
  const byLinkKey = new Map();
  parentLinkKeys.forEach((linkKey, index) => {
    if (!byLinkKey.has(linkKey)) byLinkKey.set(linkKey, parentRecordKeys[index]);
  });
  return childForeignKeys.map((key) => byLinkKey.get(key) ?? '');
}

function versionValues(table, rows) {
  const candidates = ['_version', 'form_version', 'FormVersion', 'formversion', 'version', '__version__', '_submission___version__'];
  for (const candidate of candidates) {
    const column = findColumn(table, candidate);
    if (column !== undefined) return columnValues(table, column, rows);
  }
  return rows.map(() => '');
}

function fieldAvailable(options, spec, field, table, row) {
  if (!options.fieldAvailable) return true;
  const version = versionValues(table, [row])[0];
  return options.fieldAvailable(spec.name, field.name, version);
}

function choiceDetailColumn(table, field) {
  const prefixes = field.groupPath?.length
    ? [field.groupPath.join('/') + '/', field.groupPath.join('-') + '-', '']
    : [''];
  for (const prefix of prefixes) {
    for (const separator of ['/', '-', '___', '__']) {
      const column = findColumn(table, `${prefix}${field.choiceSource}${separator}${field.choiceCode}`);
      if (column !== undefined) return column;
    }
  }
  return undefined;
}

function sourceCells(field, table, rows, options, spec) {
  const column = fieldColumn(table, field);
  return rows.map((row) => {
    if (!fieldAvailable(options, spec, field, table, row)) return null;
    return column === undefined ? null : cell(table, row, column);
  });
}

function addAccount(actions, index, action) {
  if (!actions.has(index)) actions.set(index, []);
  actions.get(index).push(action);
}

function reportVersionDifferences(report, spec, table, rows, options) {
  if (!options.fieldAvailable) return;
  for (const field of spec.fields) {
    const states = rows.map((row) => fieldAvailable(options, spec, field, table, row));
    if (states.includes(true) && states.includes(false)) {
      pushReport(report, 'version_difference', spec.name, field.name, 'field is not present in every form version');
    }
  }
}

function mapXlsTable(spec, table, keyName, keyValues, options, report) {
  const rows = allRows(table);
  if (keyValues.length !== rows.length) throw new Error(`record key count does not match ${table.name}`);
  const actions = new Map();
  const keyField = { ...systemField(keyName, 'text'), sourceName: options.keySourceHeader || '' };
  const builds = [{ field: keyField, cells: keyValues }];
  if (options.keySourceColumn !== undefined) {
    addAccount(actions, options.keySourceColumn, {
      action: table.headers[options.keySourceColumn] === keyName ? 'record_key' : 'renamed_to_record_key',
      target: keyName,
    });
    if (table.headers[options.keySourceColumn] !== keyName) {
      pushReport(report, 'renamed_field', spec.name, table.headers[options.keySourceColumn], `renamed to ${keyName}`);
    }
  }
  const skipSystem = new Set([keyName]);
  for (const [index, header] of table.headers.entries()) {
    if (skipSystem.has(header) || !isSystemHeader(header)) continue;
    if (spec.fields.some((field) => fieldColumn(table, field) === index)) continue;
    builds.push({ field: systemField(header, systemType(header)), cells: columnValues(table, index, rows) });
    addAccount(actions, index, { action: 'system_column', target: header });
  }

  const originals = new Map();
  const detailColumns = new Map();
  for (const field of spec.fields.filter((f) => f.kind === 'select_multiple_original')) {
    originals.set(field.name, sourceCells(field, table, rows, options, spec));
  }
  for (const field of spec.fields) {
    let cells;
    if (field.kind === 'select_multiple_original') {
      cells = originals.get(field.name) ?? rows.map(() => null);
    } else if (field.kind === 'select_multiple_choice') {
      const original = originals.get(field.choiceSource) ?? rows.map(() => null);
      const detailColumn = choiceDetailColumn(table, field);
      detailColumns.set(field.name, detailColumn);
      cells = rows.map((row, index) => {
        if (!fieldAvailable(options, spec, field, table, row)) return null;
        if (detailColumn !== undefined) {
          const detail = cell(table, row, detailColumn).trim();
          return ['1', 'true', 'yes', 'checked'].includes(detail.toLowerCase()) ? 'true' : 'false';
        }
        const raw = original[index];
        if (raw === null || raw === undefined) return null;
        return String(raw).split(/\s+/).includes(field.choiceCode) ? 'true' : 'false';
      });
    } else {
      cells = sourceCells(field, table, rows, options, spec);
    }
    builds.push({ field, cells });
  }

  for (const field of spec.fields) {
    if (field.kind === 'select_multiple_choice') {
      const detail = detailColumns.get(field.name);
      if (detail !== undefined) addAccount(actions, detail, { action: 'select_multiple_detail', target: field.name });
      if (detail === undefined && fieldColumn(table, { ...field, sourceName: field.choiceSource }) === undefined) {
        pushReport(report, 'missing_field', spec.name, field.name, 'choice has neither a detail column nor its source column');
      }
    } else {
      const column = fieldColumn(table, field);
      if (column !== undefined) addAccount(actions, column, { action: 'form_field', target: field.name });
      else pushReport(report, 'missing_field', spec.name, field.name, 'form field has no matching export column');
    }
  }
  reportVersionDifferences(report, spec, table, rows, options);
  for (const [index, header] of table.headers.entries()) {
    for (const action of actions.get(index) || []) accountColumn(report, table.name, spec.name, header, action.action, action.target);
    if (!actions.has(index)) {
      accountColumn(report, table.name, spec.name, header, 'unmapped_column', null);
      pushReport(report, 'unmapped_column', spec.name, header, 'export column has no form field or system mapping');
    }
  }
  return buildDataset(spec.name, builds, report);
}

function readXlsTables(format, bytes) {
  if (format === 'xlsx') return xlsxTables(bytes);
  if (format === 'zip') return zipTables(bytes);
  return [csvTable('export', bytes)];
}

export function mapXlsExport(form, source, options = {}) {
  const tables = readXlsTables(source.format, source.bytes);
  const report = emptyReport();
  const rootSpec = form.datasets.find((d) => d.parent === null || d.parent === undefined);
  if (!rootSpec) throw new Error('form has no root dataset');
  const rootIndex = tableIndex(tables, rootSpec.name, true);
  if (rootIndex < 0) throw new Error('export has no root data table');
  const rootTable = tables[rootIndex];
  const key = keyColumn(options.platform, rootTable);
  const rootRows = allRows(rootTable);
  const rootKeys = columnValues(rootTable, key.sourceColumn, rootRows);
  const datasets = [mapXlsTable(rootSpec, rootTable, key.canonical, rootKeys, {
    ...options,
    keySourceColumn: key.sourceColumn,
    keySourceHeader: rootTable.headers[key.sourceColumn],
  }, report)];
  const links = [];
  const matched = new Set([rootIndex]);
  const datasetTables = new Map([[rootSpec.name, rootIndex]]);
  const datasetRecordKeys = new Map([[rootSpec.name, rootKeys]]);
  for (const childSpec of form.datasets.filter((d) => d.parent)) {
    const childIndex = childTableIndex(tables, childSpec.name, rootSpec.name);
    if (childIndex < 0) {
      pushReport(report, 'missing_field', childSpec.name, childSpec.name, 'repeat group has no matching export sheet or csv member');
      continue;
    }
    matched.add(childIndex);
    const childTable = tables[childIndex];
    const parentIndex = datasetTables.get(childSpec.parent);
    const parentTable = tables[parentIndex];
    const repeat = repeatLink(childTable, parentTable, options.platform);
    const parentRecordKeys = datasetRecordKeys.get(childSpec.parent);
    const parentRows = allRows(parentTable);
    const parentLinkColumn = repeat.parentKey === key.canonical ? undefined : findColumn(parentTable, repeat.parentKey);
    if (repeat.parentKey !== key.canonical && parentLinkColumn === undefined) {
      throw new Error(`parent table ${parentTable.name} has no link key column ${repeat.parentKey}`);
    }
    const parentLinkKeys = repeat.parentKey === key.canonical
      ? parentRecordKeys
      : columnValues(parentTable, parentLinkColumn, parentRows);
    const childRecordKeys = deriveRecordKeys(repeat.keyValues, parentLinkKeys, parentRecordKeys);
    datasets.push(mapXlsTable(childSpec, childTable, key.canonical, childRecordKeys, {
      ...options,
      keySourceColumn: undefined,
      keySourceHeader: null,
    }, report));
    datasetTables.set(childSpec.name, childIndex);
    datasetRecordKeys.set(childSpec.name, childRecordKeys);
    links.push({
      parent: childSpec.parent,
      child: childSpec.name,
      parent_key: [repeat.parentKey],
      child_key: [repeat.childKey],
      kind: 'repeat_group',
    });
    pushReport(report, 'shape', childSpec.name, childSpec.name, `repeat group emitted as child of ${childSpec.parent}`);
  }
  tables.forEach((table, index) => {
    if (matched.has(index)) return;
    pushReport(report, 'unmapped_sheet', '', table.name, 'export sheet has no matching form dataset');
    for (const header of table.headers) {
      accountColumn(report, table.name, '', header, 'unmapped_column', null);
      pushReport(report, 'unmapped_column', table.name, header, 'column is in an unmapped sheet');
    }
  });
  return { datasets, links, key: { record: key.canonical, event: null, instance: null }, report };
}
