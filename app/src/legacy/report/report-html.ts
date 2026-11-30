// Self-contained HTML rendering of the migration report (v1.1 spec
// §6.2): one document, inline CSS only, no scripts or external assets.

import { t } from '../../ui/strings';

export interface ReportField {
  name: string;
  legacyType: string;
  type: string;
}

export interface ReportView {
  name: string;
  records: number;
  fields: ReportField[];
}

export interface ReportEntry {
  kind: string;
  item: string;
  reason: string;
}

export interface ProgramSummary {
  name: string;
  supported: string[];
  unsupported: string[];
}

export interface ValidationLine {
  id: string;
  method: string;
  references: string;
  worstError: string;
}

export interface ValidationSection {
  command: string;
  entries: ValidationLine[];
}

export interface ComparisonRow {
  command: string;
  label: string;
  ei7Text: string;
  epioraText: string;
  status: 'equal' | 'different' | 'missing';
}

export interface OwnOutputResult {
  fileName: string;
  rows: ComparisonRow[];
  compared: number;
}

export interface MigrationReportData {
  projectName: string;
  sourceFile: string;
  importedAt: string;
  views: ReportView[];
  entries: ReportEntry[];
  programs: ProgramSummary[];
  validation: ValidationSection[];
}

function esc(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function table(headers: string[], rows: string[][]): string {
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` +
    `<tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

export function renderReportHtml(
  data: MigrationReportData,
  ownOutput: OwnOutputResult[] = [],
): string {
  const r = t.report;
  const parts: string[] = [];
  parts.push(`<h1>${esc(r.title)}: ${esc(data.projectName)}</h1>`);
  parts.push(`<p>${esc(data.sourceFile)} · ${esc(data.importedAt)}</p>`);
  parts.push(`<h2>${esc(r.importSection)}</h2>`);
  for (const view of data.views) {
    parts.push(`<h3>${esc(view.name)} — ${view.records} ${esc(r.recordsSuffix)}</h3>`);
    parts.push(table(
      [r.fieldCol, r.legacyTypeCol, r.epioraTypeCol],
      view.fields.map((f) => [f.name, f.legacyType, f.type]),
    ));
  }
  parts.push(`<h2>${esc(r.entriesCaption)}</h2>`);
  parts.push(table(
    [r.kindCol, r.itemCol, r.reasonCol],
    data.entries.map((e) => [e.kind, e.item, e.reason]),
  ));
  parts.push(`<h2>${esc(r.programs)}</h2>`);
  parts.push(table(
    [r.programCol, r.supportedCol, r.unsupportedCol],
    data.programs.map((p) => [p.name, p.supported.join(', '), p.unsupported.join(', ')]),
  ));
  parts.push(`<h2>${esc(r.validation)}</h2>`);
  for (const section of data.validation) {
    parts.push(`<h3>${esc(section.command)}</h3>`);
    parts.push(table(
      [r.statisticCol, r.methodCol, r.referencesCol, r.worstErrorCol],
      section.entries.map((e) => [e.id, e.method, e.references, e.worstError]),
    ));
  }
  parts.push(`<h2>${esc(r.ownOutput)}</h2>`);
  if (ownOutput.length === 0) {
    parts.push(`<p>${esc(r.none)}</p>`);
  }
  for (const file of ownOutput) {
    parts.push(`<h3>${esc(file.fileName)}</h3>`);
    parts.push(`<p>${file.compared} ${esc(r.comparedSuffix)}</p>`);
    parts.push(table(
      [r.commandCol, r.labelCol, r.ei7ValueCol, r.epioraValueCol, r.statusCol],
      file.rows.map((row) => [row.command, row.label, row.ei7Text, row.epioraText, r[row.status]]),
    ));
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(r.title)} — ${esc(data.projectName)}</title>
<style>
body{font-family:system-ui,sans-serif;margin:2rem;color:#17202a;background:#fff}
table{border-collapse:collapse;width:100%;margin-block:1rem;font-size:.92rem}
th,td{border:1px solid #aab2bd;padding:.35rem .5rem;text-align:left;vertical-align:top}
th{background:#eef1f4}h1,h2,h3{line-height:1.25}p{max-width:70rem}
</style>
</head>
<body>
${parts.join('\n')}
</body>
</html>
`;
}
