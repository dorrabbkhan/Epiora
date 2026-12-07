import { receiptSha256 } from './canonical.ts';
import type { SourceEdge } from './session.ts';

export function receiptV5(receipt: unknown, source: SourceEdge[]): unknown {
  const r = receipt as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r, receipt_version: 5, source: dedupe(source) };
  delete out.calculator;
  out.receipt_sha256 = receiptSha256(out);
  return out;
}
function dedupe(source: SourceEdge[]): SourceEdge[] {
  const seen = new Set<string>(); const out: SourceEdge[] = [];
  for (const s of source) { const k = `${s.name}\0${s.size}\0${s.sha256}\0${s.dataset_hash}`; if (!seen.has(k)) { seen.add(k); out.push(s); } }
  return out;
}
