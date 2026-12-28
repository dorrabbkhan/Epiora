export interface Envelope<O = unknown> {
  result: O;
  explain: string;
  receipt: unknown | null;
  validation: Record<string, string> | null;
  r_script?: string;
  notes: unknown[];
}

const VALIDATION_ORIGIN = 'https://epiora-dev.netlify.app';

export function validationLinks(receipt: unknown): Record<string, string> {
  const entries = (receipt as { validation?: Array<{ statistic?: unknown }> } | null)?.validation ?? [];
  const out: Record<string, string> = {};
  for (const entry of entries) {
    if (typeof entry.statistic === 'string') {
      out[entry.statistic] = `${VALIDATION_ORIGIN}/validation#${encodeURIComponent(entry.statistic)}`;
    }
  }
  return out;
}

export function envelope<O>(result: O, receipt: unknown, explain = '', notes: unknown[] = [], rScript?: string): Envelope<O> {
  const env: Envelope<O> = { result, explain, receipt, validation: validationLinks(receipt), notes };
  if (rScript !== undefined) env.r_script = rScript;
  return env;
}

export function metadataEnvelope<O>(result: O, notes: unknown[] = []): Envelope<O> {
  return { result, explain: '', receipt: null, validation: null, notes };
}
