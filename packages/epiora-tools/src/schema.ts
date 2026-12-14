import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../schemas/', import.meta.url));
const cache = new Map<string, Record<string, unknown>>();
export function schema(name: string): Record<string, unknown> {
  let s = cache.get(name);
  if (!s) {
    s = JSON.parse(readFileSync(`${dir}${name}.json`, 'utf8')) as Record<string, unknown>;
    cache.set(name, s);
  }
  return s;
}
export function inputSchema(name: string): Record<string, unknown> { const s=schema(name); const d=s.definitions as Record<string, unknown>; return { ...(d.input as Record<string, unknown>), definitions: d }; }
export function outputSchema(name: string): Record<string, unknown> {
  const s=schema(name); const d=s.definitions as Record<string, unknown>;
  return { ...(d.output as Record<string, unknown>), definitions: d };
}
export function schemaComment(name: string): { expose?: string[]; errors?: unknown } {
  return JSON.parse(String(schema(name).$comment)) as { expose?: string[]; errors?: unknown };
}

export function toolDescription(name: string): string { return String(schema(name).description ?? ''); }
export function toolExpose(name: string): Array<'local'|'cli'|'hosted'> { return (schemaComment(name).expose ?? []) as Array<'local'|'cli'|'hosted'>; }
