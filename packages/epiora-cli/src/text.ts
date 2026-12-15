function scalar(value: unknown): boolean {
  return value === null || ['string', 'number', 'boolean', 'bigint'].includes(typeof value);
}

function show(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '';
  if (scalar(value)) return String(value);
  return JSON.stringify(value) ?? '';
}

function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i] ?? cell.length)).join('  ').trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

function indent(text: string): string {
  return text.split('\n').map((row) => `  ${row}`).join('\n');
}

function arrayTable(rows: unknown[]): string {
  if (rows.every((row) => row !== null && typeof row === 'object' && !Array.isArray(row))) {
    const objects = rows as Array<Record<string, unknown>>;
    const columns = [...new Set(objects.flatMap((row) => Object.keys(row)))];
    if (columns.length > 0 && columns.length <= 8) {
      return table(columns, objects.map((row) => columns.map((column) => show(row[column]))));
    }
  }
  return rows.map((row) => `- ${show(row)}`).join('\n');
}

export function renderValue(value: unknown): string {
  if (scalar(value) || value === undefined) return show(value);
  if (Array.isArray(value)) return value.length === 0 ? '(empty)' : arrayTable(value);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '(empty)';
  const direct = entries.filter(([, v]) => scalar(v) || v === undefined);
  const nested = entries.filter(([, v]) => !(scalar(v) || v === undefined));
  const parts: string[] = [];
  if (direct.length > 0) parts.push(table(['name', 'value'], direct.map(([k, v]) => [k, show(v)])));
  for (const [key, child] of nested) parts.push(`${key}:\n${indent(renderValue(child))}`);
  return parts.join('\n');
}

export function renderTextEnvelope(envelope: unknown): string {
  const env = envelope as Record<string, unknown>;
  const parts = [`result\n${indent(renderValue(env.result))}`];
  if (typeof env.explain === 'string' && env.explain !== '') parts.push(`explain\n${indent(env.explain)}`);
  if (env.receipt !== null && env.receipt !== undefined) parts.push(`receipt\n${indent(renderValue(env.receipt))}`);
  if (env.validation !== null && env.validation !== undefined && Object.keys(env.validation as object).length > 0) {
    parts.push(`validation\n${indent(renderValue(env.validation))}`);
  }
  if (typeof env.r_script === 'string') parts.push('r_script\n  (present; use JSON output for the exact script)');
  if (Array.isArray(env.notes) && env.notes.length > 0) parts.push(`notes\n${indent(renderValue(env.notes))}`);
  return `${parts.join('\n\n')}\n`;
}
