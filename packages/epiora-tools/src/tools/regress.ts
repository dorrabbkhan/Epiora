import { defineTool, type Tool, type ToolContext } from '../define.ts';
import { envelope, type Envelope } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { explainFor, materialize, workingStamp } from '../analysis.ts';
import type { DatasetEntry } from '../session.ts';
import type { Engines } from '../engines.ts';

export type ModelProcedure = 'regress' | 'logistic';

function invalid(message: string): never {
  throw Object.assign(new Error(message), { code: 'invalid_options' });
}

function signed(n: number, width: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + String(Math.abs(n)).padStart(width - sign.length, '0');
}

function truncDiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

function clockTime(t: number): string {
  return `${signed(truncDiv(t, 3600), 2)}:${signed(truncDiv(t % 3600, 60), 2)}:${signed(t % 60, 2)}`;
}

function isoDate(days: number): string {
  const z = days + 719468;
  const era = truncDiv(z >= 0 ? z : z - 146096, 146097);
  const doe = z - era * 146097;
  const yoe = truncDiv(doe - truncDiv(doe, 1460) + truncDiv(doe, 36524) - truncDiv(doe, 146096), 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + truncDiv(yoe, 4) - truncDiv(yoe, 100));
  const mp = truncDiv(5 * doy + 2, 153);
  const d = doy - truncDiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return `${signed(y + (m <= 2 ? 1 : 0), 4)}-${signed(m, 2)}-${signed(d, 2)}`;
}

function realLabel(value: number): string {
  if (!Number.isFinite(value)) invalid('real levels must be finite');
  if (value === 0) return Object.is(value, -0) ? '-0.0' : '0.0';
  const sign = value < 0 ? '-' : '';
  const parts = Math.abs(value).toExponential().split('e');
  const digits = (parts[0] ?? '').replace('.', '');
  const exponent = Number(parts[1] ?? 0);
  const length = digits.length;
  const kk = exponent + 1;
  const k = exponent - (length - 1);
  if (k >= 0 && kk <= 16) return sign + digits + '0'.repeat(kk - length) + '.0';
  if (kk > 0 && kk <= 16) return `${sign}${digits.slice(0, kk)}.${digits.slice(kk)}`;
  if (kk > -5 && kk <= 0) return `${sign}0.${'0'.repeat(-kk)}${digits}`;
  if (length === 1) return `${sign}${digits}e${kk - 1}`;
  return `${sign}${digits[0]}.${digits.slice(1)}e${kk - 1}`;
}

function levelLabel(level: any): string {
  switch (level?.type) {
    case 'integer': return String(level.value);
    case 'real': return realLabel(level.value);
    case 'text': return String(level.value);
    case 'boolean': return level.value ? 'TRUE' : 'FALSE';
    case 'date': return isoDate(level.value);
    case 'time': return clockTime(level.value);
    case 'date_time': {
      const days = Math.floor(level.value / 86400);
      return `${isoDate(days)} ${clockTime(level.value - days * 86400)}`;
    }
    default: invalid('a level term needs a typed level value');
  }
}

function inputTerm(term: any): Record<string, unknown> {
  if (term?.type === 'variable' && typeof term.name === 'string' && term.name !== '') return { Var: term.name };
  if (term?.type === 'level' && typeof term.variable === 'string' && term.variable !== '') {
    return { Level: { var: term.variable, level: levelLabel(term.level) } };
  }
  if (term?.type === 'interaction' && Array.isArray(term.terms) && term.terms.length >= 2) {
    return { Interaction: term.terms.map(inputTerm) };
  }
  return invalid('malformed regression term');
}

export function modelSpecFromInput(input: any, procedure: ModelProcedure): Record<string, unknown> {
  if (typeof input?.dependent !== 'string' || input.dependent === '') invalid('dependent must be a non-empty variable name');
  if (!Array.isArray(input?.terms) || input.terms.length === 0) invalid('terms must be a non-empty array');
  if (procedure === 'logistic' && input.weight !== undefined) invalid('logistic does not accept a weight');
  return {
    dependent: input.dependent,
    terms: input.terms.map(inputTerm),
    weight: input.weight ?? null,
    intercept: input.intercept ?? true,
    conf: input.conf ?? 0.95,
  };
}

function upgradeReceipt(receipt: any, source: unknown[], core: any): Record<string, unknown> {
  const upgraded: Record<string, unknown> = { ...receipt, receipt_version: 5, source, receipt_sha256: '' };
  delete upgraded.calculator;
  upgraded.receipt_sha256 = core.receiptV5Sha256(upgraded);
  return upgraded;
}

export function executeModel(enginesValue: Engines, bytes: Uint8Array, procedure: ModelProcedure, spec: unknown, engineCtx: Record<string, unknown>): any {
  return JSON.parse(enginesValue.model[procedure](bytes, JSON.stringify(spec), JSON.stringify(engineCtx)));
}

export async function runModel(ctx: ToolContext, d: DatasetEntry, procedure: ModelProcedure, spec: unknown): Promise<Envelope> {
  const bytes = await materialize(ctx.engines, d);
  const stamp = workingStamp(d);
  const engineCtx = {
    timestamp: new Date().toISOString(),
    project: null,
    working_view: stamp,
    dataset: { id: d.datasetId, version: d.version },
  };
  const out = executeModel(ctx.engines, bytes, procedure, spec, engineCtx);
  const source = [...d.source, ...(d.linkedSources ?? [])];
  const receipt = upgradeReceipt(out.receipt, source, ctx.engines.core);
  let rScript: string | undefined;
  try {
    rScript = ctx.engines.core.exportR(d.datasetId, d.version, bytes, stamp, procedure, spec, receipt.receipt_sha256).script;
  } catch (e) {
    if ((e as { code?: unknown })?.code !== 'export_not_available') throw e;
  }
  return envelope(out.result, receipt, explainFor(ctx.engines, d, procedure, spec, receipt), out.notes ?? [], rScript);
}

export function regressTool(): Tool {
  return defineTool({
    name: 'regress',
    description: toolDescription('regress'),
    input: inputSchema('regress'),
    output: outputSchema('regress'),
    expose: toolExpose('regress'),
    handler: async (input: any, ctx) => {
      const d = ctx.sessions.dataset(input.session_id, input.dataset_id);
      return runModel(ctx, d, 'regress', modelSpecFromInput(input, 'regress'));
    },
  });
}
