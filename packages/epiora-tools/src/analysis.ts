import { validationLinks } from './envelope.ts';
import { renderExplanation } from './explain-render.ts';
import type { DatasetEntry } from './session.ts';
import type { Engines } from './engines.ts';

export function recipeTextOf(d: DatasetEntry): string {
  const dt = new Date(d.asOf); const p = (n:number)=>String(n).padStart(2,'0');
  const head = `AS-OF ${dt.getUTCFullYear()}-${p(dt.getUTCMonth()+1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
  return d.steps.length ? `${head}\n${d.steps.join('\n')}` : head;
}
export function workingStamp(d: DatasetEntry): Record<string, unknown> | null {
  if (d.steps.length === 0) return null;
  return { source:{id:d.datasetId,version:d.version,sha256:d.sourceHash}, recipe_text:recipeTextOf(d), recipe_sha256:d.recipeSha256, view_sha256:d.viewSha256 };
}
export async function replayDataset(eng: Engines, d: DatasetEntry, linked: Record<string, Uint8Array> = {}, links: unknown[] = []): Promise<void> {
  const out = eng.lang.replay(d.sourceSnapshot, linked, recipeTextOf(d), links);
  d.snapshot = new Uint8Array(out.view); d.viewSha256 = out.viewSha256; d.recipeSha256 = out.recipeSha256; d.settings = out.settings ?? {};
}
export async function materialize(eng: Engines, d: DatasetEntry): Promise<Uint8Array> {
  if (d.steps.length && d.recipeSha256 === '') await replayDataset(eng, d);
  return d.steps.length ? d.snapshot : d.sourceSnapshot;
}
export function runProcedure(eng: Engines, d: DatasetEntry, procedure: 'freq'|'tables'|'means', options: unknown, timestamp = new Date().toISOString()): { out: any; receipt: unknown; rScript?: string } {
  const bytes = d.steps.length ? d.snapshot : d.sourceSnapshot;
  const handle = eng.core.datasetFromSnapshot(d.datasetId, d.version, bytes);
  try {
    const stamp = workingStamp(d);
    const ctx = { timestamp, project: null, working_view: stamp };
    const source = [...d.source, ...(d.linkedSources ?? [])];
    const exportName = { freq: 'freqFile', tables: 'tablesFile', means: 'meansFile' }[procedure];
    const out = eng.core[exportName](handle, options, ctx, source);
    const receipt = out.receipt;
    const rScript = eng.core.exportR(d.datasetId, d.version, bytes, stamp, procedure, options, receipt.receipt_sha256).script;
    return { out, receipt, rScript };
  } finally { handle.free(); }
}
export function explainFor(eng: Engines, d: DatasetEntry, procedure: string, options: unknown, receipt: unknown): string {
  const stat = ((receipt as {validation?:Array<{statistic?:string}>}).validation ?? [])[0]?.statistic;
  if (!stat) return '';
  try {
    const bytes = d.steps.length ? d.snapshot : d.sourceSnapshot;
    const h = eng.core.datasetFromSnapshot(d.datasetId, d.version, bytes);
    try {
      const concrete = stat.replaceAll('[]', '[0]');
      return renderExplanation(eng.core.explainProcedure(h, procedure, options, concrete));
    } finally { h.free(); }
  } catch { return ''; }
}

export function explainCalculator(eng: Engines, id: string, inputs: unknown, receipt: unknown): string {
  const stat = ((receipt as {validation?:Array<{statistic?:string}>}).validation ?? [])[0]?.statistic;
  if (!stat) return '';
  const concrete = stat.replaceAll('[]', '[0]');
  const text = renderExplanation(eng.core.explainCalculator(id, inputs, concrete));
  if (text === '') throw Object.assign(new Error(`no explain trace for ${concrete}`), { code: 'explain_unknown' });
  return text;
}
export { validationLinks };
