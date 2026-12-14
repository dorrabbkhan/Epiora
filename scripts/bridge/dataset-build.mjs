// Shared typed-dataset construction for the independent bridge goldens.

import { choiceLabelValue } from './formspec.mjs';
import { convertCell } from './values.mjs';

export function pushReport(report, kind, dataset, item, message) {
  report.entries.push({ kind, dataset, item, message });
}

export function accountColumn(report, table, dataset, column, action, target = null) {
  report.columns.push({ table, dataset, column, action, target });
}

export function buildDataset(name, builds, report = null) {
  const columns = builds.map(({ field, cells }) => {
    let coerced = 0;
    const values = cells.map((raw) => {
      const converted = convertCell(raw, field);
      if (converted === null && raw !== null && raw !== undefined && String(raw).trim() !== '') coerced += 1;
      return converted;
    });
    if (report && coerced > 0) {
      pushReport(report, 'coerced_values', name, field.name, `${coerced} non-missing values coerced to missing`);
    }
    return {
      name: field.name,
      type: field.valueType,
      values,
      field,
      meta: {
        prompt: field.label,
        legacy_type: field.system ? 'system' : field.sourceType,
        legacy_name: field.sourceName && field.sourceName !== field.name ? field.sourceName : undefined,
      },
    };
  });
  const labelSets = [];
  for (const { field } of builds) {
    if (field.kind !== 'select_one' || field.choices.length === 0) continue;
    const entries = field.choices.flatMap((choice) => {
      const value = choiceLabelValue(choice.code, field.valueType);
      return value ? [[value, choice.label]] : [];
    });
    if (entries.length > 0) labelSets.push({ id: `${name}.${field.name}.labels`, entries });
  }
  return { id: name, version: 1, columns, label_sets: labelSets };
}

export function columnValues(table, column, rows) {
  return rows.map((row) => table.rows[row]?.[column] ?? '');
}

export function allRows(table) {
  return table.rows.map((_, index) => index);
}

export function emptyReport() {
  return { entries: [], columns: [] };
}
