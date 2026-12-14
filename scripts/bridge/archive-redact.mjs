// Redaction and deterministic rewriting of ZIP/XLSX binary response payloads.

import { csvTable, unzipEntries, xlsxTables, zipWrite } from './tabular.mjs';

function collectTablePersonal(table, redactor) {
  for (const row of table.rows) {
    redactor.collect(Object.fromEntries(table.headers.map((header, index) => [header, row[index] ?? ''])));
  }
}

function delimiterFor(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const commas = (first.match(/,/g) || []).length;
  const semicolons = (first.match(/;/g) || []).length;
  return semicolons > commas ? ';' : ',';
}

function csvCell(value) {
  const text = String(value);
  return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csvText(table, delimiter) {
  const lines = [table.headers, ...table.rows].map((row) => row.map(csvCell).join(delimiter));
  return `${lines.join('\n')}\n`;
}

function redactCsvPayload(bytes, redactor) {
  const source = bytes.toString('utf8');
  const table = csvTable('zip member', bytes);
  const submitterColumns = new Set(table.headers
    .map((header, index) => (header.toLowerCase() === 'submitterid' ? index : -1))
    .filter((index) => index >= 0));
  const rows = submitterColumns.size === 0
    ? table.rows
    : table.rows.map((row) => row.map((value, index) => (
      submitterColumns.has(index) ? redactor.submitterId(value) : value
    )));
  return Buffer.from(redactor.text(csvText({ ...table, rows }, delimiterFor(source))), 'utf8');
}

export function redactZipPayload(bytes, redactor) {
  const zipEntries = unzipEntries(bytes);
  for (const entry of zipEntries) {
    if (entry.name.toLowerCase().endsWith('.csv')) collectTablePersonal(csvTable(entry.name, entry.data), redactor);
  }
  const entries = zipEntries.map((entry) => {
    const data = entry.name.toLowerCase().endsWith('.csv')
      ? redactCsvPayload(entry.data, redactor)
      : entry.data;
    redactor.assertClean(data, `zip member ${entry.name}`);
    return [entry.name, data];
  });
  return zipWrite(entries);
}

export function redactXlsxPayload(bytes, redactor) {
  for (const table of xlsxTables(bytes)) collectTablePersonal(table, redactor);
  const entries = unzipEntries(bytes).map((entry) => {
    const data = entry.name.endsWith('.xml') || entry.name.endsWith('.rels')
      ? Buffer.from(redactor.text(entry.data.toString('utf8')), 'utf8')
      : entry.data;
    redactor.assertClean(data, `xlsx member ${entry.name}`);
    return [entry.name, data];
  });
  return zipWrite(entries);
}
