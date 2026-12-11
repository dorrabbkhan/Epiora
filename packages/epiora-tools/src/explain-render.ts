import { templateFor } from '@epiora-placeholder/explain';

interface Explanation {
  statistic: string;
  kind: string;
  steps: Array<{ formula: string; values: Record<string, number>; result: number | { undefined: string } }>;
}

function estimateText(v: number | { undefined: string }): string {
  return typeof v === 'number' ? String(v) : `undefined (${v.undefined})`;
}

/** Render one engine explanation as plain text using the shared v1.0
 *  templates. Every numeric value below is copied from the engine's
 *  trace; no value is recomputed, rounded or reformatted. */
export function renderExplanation(explanation: Explanation): string {
  const parts: string[] = [];
  for (const step of explanation.steps) {
    const tpl = templateFor(step.formula);
    const values = Object.entries(step.values).map(([k, v]) => `${k} = ${String(v)}`).join(', ');
    parts.push(
      `${explanation.statistic}: ${tpl?.words ?? step.formula} ` +
      `Inputs: ${values}. Result: ${estimateText(step.result)}.` +
      (tpl ? ` Source: ${tpl.source}.` : ''),
    );
  }
  return parts.join('\n');
}
