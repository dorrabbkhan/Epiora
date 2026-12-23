import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The schemas ship next to this file in the source tree and in the
// published package. In the hosted function bundle this file is
// inlined into the single-file entry under `netlify/functions/` (or
// `app/netlify/functions/`), so the same files are found through the
// zip root instead; `process.cwd()` is the zip root there. The first
// candidate that holds the schemas wins.
export function schemaDir(): string {
  const candidates = [
    fileURLToPath(new URL('../schemas/', import.meta.url)),
    fileURLToPath(new URL('../../../packages/epiora-tools/schemas/', import.meta.url)),
    fileURLToPath(new URL('../../packages/epiora-tools/schemas/', import.meta.url)),
    join(process.cwd(), 'packages/epiora-tools/schemas'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'list_calculators.json'))) return candidate.endsWith('/') ? candidate : `${candidate}/`;
  }
  return candidates[0]!;
}
const dir = schemaDir();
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
