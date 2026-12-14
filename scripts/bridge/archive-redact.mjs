// Redaction and deterministic rewriting of ZIP/XLSX binary response payloads.

import { csvTable, unzipEntries, xlsxTables, zipWrite } from './tabular.mjs';

function collectTablePersonal(table, redactor) {
  for (const row of table.rows) {
    redactor.collect(Object.fromEntries(table.headers.map((header, index) => [header, row[index] ?? ''])));
  }
}

export function redactZipPayload(bytes, redactor) {
  const zipEntries = unzipEntries(bytes);
  for (const entry of zipEntries) {
    if (entry.name.toLowerCase().endsWith('.csv')) collectTablePersonal(csvTable(entry.name, entry.data), redactor);
  }
  const entries = zipEntries.map((entry) => {
    const data = entry.name.toLowerCase().endsWith('.csv')
      ? Buffer.from(redactor.text(entry.data.toString('utf8')), 'utf8')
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
