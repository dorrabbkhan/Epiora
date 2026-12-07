import { createHash } from 'node:crypto';

function stringJson(s: string): string {
  return `"${[...s].map((c) => {
    const n = c.codePointAt(0)!;
    return c === '"' ? '\\"' : c === '\\' ? '\\\\' : n < 0x20 ? `\\u00${n.toString(16).padStart(2, '0')}` : c;
  }).join('')}"`;
}

export function canonicalJson(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 'null';
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) return String(v);
    return String(v).replace(/e\+/, 'e');
  }
  if (typeof v === 'string') return stringJson(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${stringJson(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return 'null';
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function receiptSha256(receipt: Record<string, unknown>): string {
  const copy = { ...receipt };
  delete copy.receipt_sha256;
  return sha256Hex(canonicalJson(copy));
}
