// `run_commands`: the v1.1 interpreter over the in-memory session.
// Cleaning commands are canonicalised and replayed by epiora-lang;
// procedures run through core-wasm and carry their full nested
// envelope; unsupported forms are reported rather than skipped.

import { defineTool, type Tool, type ToolContext } from '../define.ts';
import { metadataEnvelope, envelope, type Envelope } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { explainFor, runProcedure, replayDataset } from '../analysis.ts';
import { gridPage } from '../snapshot.ts';
import { isRowLevelResult } from '../rows.ts';
import { errorCode, errorMessage } from '../errors.ts';
import type { DatasetEntry, Session } from '../session.ts';
import { runModel } from './regress.ts';

type TermJson =
  | { Var: string }
  | { Level: { var: string; level: string } }
  | { Interaction: TermJson[] };

interface ModelSpecJson {
  dependent: string;
  terms: TermJson[];
  weight: string | null;
  intercept: boolean;
  conf: number;
}

interface ActionJson {
  manage?: { line?: number; command?: unknown };
  procedure?: {
    line: number;
    name: string;
    options: { vars?: string[]; opts?: Record<string, unknown>; all?: boolean; except?: string[] };
    may_differ?: boolean;
  };
  regress?: { line: number; spec: ModelSpecJson; may_differ?: boolean };
  logistic?: { line: number; spec: ModelSpecJson; may_differ?: boolean };
  read?: { line?: number; target?: { name?: string } };
  write?: { line?: number; target?: unknown };
  list?: { line?: number; vars?: string[] };
  unsupported?: { line: number; text?: string; command?: string; target_version?: string | null };
  note?: { line: number; text: string };
}

function lineOf(a: ActionJson): number {
  return a.manage?.line ?? a.procedure?.line ?? a.regress?.line ?? a.logistic?.line ?? a.read?.line ?? a.write?.line ?? a.list?.line ?? a.unsupported?.line ?? a.note?.line ?? 1;
}

function spellIdent(name: string): string {
  return /^[A-Za-z_@][A-Za-z0-9_@#$]*(\.[A-Za-z_@][A-Za-z0-9_@#$]*)*$/.test(name)
    ? name
    : `[${name}]`;
}

function spellVar(name: string): string {
  return name.startsWith('(') && name.endsWith(')')
    ? `(${spellIdent(name.slice(1, -1))})`
    : spellIdent(name);
}

function termText(term: TermJson): string {
  if ('Var' in term) return spellVar(term.Var);
  if ('Level' in term) return `${spellIdent(term.Level.var)}=${term.Level.level}`;
  return term.Interaction.map(termText).join('*');
}

function modelCommand(procedure: 'REGRESS' | 'LOGISTIC', spec: ModelSpecJson): string {
  const words = [procedure, spellIdent(spec.dependent), '=', ...spec.terms.map(termText)];
  if (spec.weight !== null) words.push(`WEIGHTVAR=${spellIdent(spec.weight)}`);
  if (!spec.intercept) words.push('NOINTERCEPT');
  words.push(`PVALUE=${spec.conf}`);
  return words.join(' ');
}

function commandOf(a: ActionJson, lang: any): string {
  if (a.manage) {
    try { return lang.printCommand(a.manage.command); } catch { return 'command'; }
  }
  if (a.procedure) return a.procedure.name;
  if (a.regress) return modelCommand('REGRESS', a.regress.spec);
  if (a.logistic) return modelCommand('LOGISTIC', a.logistic.spec);
  if (a.read) return `READ ${a.read.target?.name ?? ''}`.trim();
  if (a.write) return 'WRITE';
  if (a.list) return 'LIST';
  return a.unsupported?.command ?? a.unsupported?.text ?? a.note?.text ?? 'command';
}

function commandEnvelope(result: Record<string, unknown>): Envelope<Record<string, unknown>> {
  return { result, explain: '', receipt: null, validation: null, notes: [] };
}

function rowsError() {
  return { code: 'rows_not_allowed', message: 'row-level output is refused unless the server starts with --allow-rows' };
}

function setExecution(command: unknown): { kind: 'implemented' | 'note' | 'unsupported'; detail: string } | null {
  const set = (command as { set?: Record<string, unknown> } | null)?.set;
  if (!set) return null;
  const key = Object.keys(set)[0];
  if (!key) return null;
  const kind = key === 'missing' || key === 'process' ? 'implemented' : key === 'deleted' || key === 'select' ? 'note' : 'unsupported';
  return { kind, detail: `SET ${key.toUpperCase()}` };
}

function optionNames(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return [];
}

function optionBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return null;
  if (['ON', 'TRUE', 'YES'].includes(value.toUpperCase())) return true;
  if (['OFF', 'FALSE', 'NO'].includes(value.toUpperCase())) return false;
  return null;
}

function listOutput(bytes: Uint8Array, vars: string[]): Record<string, unknown> {
  const page = gridPage(bytes, 0, 100);
  const names = page.columns.map((c) => c.name);
  const sel = vars.length === 0 || vars[0] === '*' ? names : vars.map((wanted) => {
    const found = names.find((n) => n.toUpperCase() === wanted.toUpperCase());
    if (!found) throw Object.assign(new Error(`LIST variable ${wanted} is not in the working view`), { code: 'unknown_variable' });
    return found;
  });
  const ix = sel.map((v) => names.indexOf(v));
  return {
    columns: sel,
    rows: page.rows.map((r) => ix.map((i) => r[i] ?? null)),
    total_rows: page.total,
    shown_rows: page.rows.length,
  };
}

function linkedInput(session: Session, current: DatasetEntry): { linked: Record<string, Uint8Array>; links: unknown[] } {
  const linked: Record<string, Uint8Array> = {};
  for (const d of session.datasets.values()) {
    if (d.datasetId !== current.datasetId) linked[d.name] = d.sourceSnapshot;
  }
  const links = (current.links ?? []).filter((l) =>
    String((l as { parent?: string }).parent ?? '').toLowerCase() === current.name.toLowerCase());
  return { linked, links };
}

async function replayCurrent(ctx: ToolContext, session: Session, current: DatasetEntry): Promise<void> {
  const { linked, links } = linkedInput(session, current);
  await replayDataset(ctx.engines, current, linked, links);
  const related: typeof current.source = [];
  for (const step of current.steps) {
    const m = /^RELATE\s+(?:"([^"]+)"|([^\s]+))/i.exec(step);
    const name = m?.[1] ?? m?.[2];
    if (!name) continue;
    const child = [...session.datasets.values()].find((d) => d.name.toLowerCase() === name.toLowerCase());
    if (child) related.push(...child.source);
  }
  current.linkedSources = related;
}

function procedureOptions(proc: NonNullable<ActionJson['procedure']>, current: DatasetEntry): { name: 'freq' | 'tables' | 'means'; options: Record<string, unknown>; unsupported: string[] } | null {
  const name = proc.name.toLowerCase();
  if (name !== 'freq' && name !== 'tables' && name !== 'means') return null;
  const vars = proc.options.vars ?? [];
  const raw = proc.options.opts ?? {};
  const unsupported: string[] = [];
  let stratify: string[] = [];
  let includeMissing = current.settings?.include_missing === true;
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'STRATAVAR') {
      const names = optionNames(value);
      if (name === 'means' || names.length === 0) unsupported.push(key);
      else stratify = names;
    } else if (key === 'INCLUDEMISSING' || key === 'INCLUDE_MISSING') {
      const parsed = optionBoolean(value);
      if (parsed === null) unsupported.push(key);
      else includeMissing = parsed;
    } else unsupported.push(key);
  }
  if (name === 'freq') {
    const excluded = new Set((proc.options.except ?? []).map((v) => v.toUpperCase()));
    const variables = proc.options.all === true
      ? gridPage(current.snapshot, 0, 0).columns.map((c) => c.name).filter((v) => !excluded.has(v.toUpperCase()))
      : vars;
    if (stratify.length > 1) unsupported.push('STRATAVAR');
    return { name, options: { variables, stratify_by: stratify[0] ?? null, include_missing: includeMissing, ci_method: 'clopper_pearson' }, unsupported };
  }
  if (name === 'means') {
    return { name, options: { variable: vars[0] ?? '', group_by: vars[1] ?? null, include_missing: includeMissing }, unsupported };
  }
  return { name, options: { exposure: { name: vars[0] ?? '', levels: null }, outcome: { name: vars[1] ?? vars[0] ?? '', levels: null }, stratify_by: stratify, include_missing: includeMissing }, unsupported };
}

function carriedAcrossRead(steps: string[]): string[] {
  return steps.filter((step) => /^DEFINE\s+\S+[\s\S]*\s(?:GLOBAL|PERMANENT)$/.test(step));
}

export function commandsTool(): Tool {
  return defineTool({
    name: 'run_commands',
    description: toolDescription('run_commands'),
    input: inputSchema('run_commands'),
    output: outputSchema('run_commands'),
    expose: toolExpose('run_commands'),
    handler: async (input: any, ctx) => {
      const session = ctx.sessions.get(input.session_id);
      let current = ctx.sessions.dataset(input.session_id, input.dataset_id);
      const actions = ctx.engines.lang.planProgramWithSource(input.commands, Object.fromEntries(session.programs)) as ActionJson[];
      const results: Record<string, unknown>[] = [];
      const unsupported: Record<string, unknown>[] = [];
      const pushUnsupported = (line: number, command: string, targetVersion?: string | null, message?: string) => {
        results.push({ line, command, status: 'unsupported' });
        const row: Record<string, unknown> = { line, command };
        if (targetVersion) row.target_version = targetVersion;
        if (message) row.message = message;
        unsupported.push(row);
      };

      for (const a of actions) {
        const line = lineOf(a);
        const command = commandOf(a, ctx.engines.lang);
        if (a.unsupported) {
          pushUnsupported(line, command, a.unsupported.target_version ?? null);
          continue;
        }
        if (a.note) {
          results.push({ line, command: a.note.text, status: 'ok', output: commandEnvelope({ note: a.note.text }) });
          continue;
        }
        if (a.manage) {
          let canonical = command;
          try { canonical = ctx.engines.lang.printCommand(a.manage.command); } catch { /* commandOf already tried */ }
          const set = setExecution(a.manage.command);
          if (set?.kind === 'unsupported') {
            pushUnsupported(line, set.detail, null, 'this SET form does not affect the engine result and is not executed');
            continue;
          }
          if (set?.kind === 'note') {
            results.push({ line, command: canonical, status: 'ok', output: commandEnvelope({ note: canonical }) });
            continue;
          }
          const prior = current.steps;
          current.steps = canonical === 'CANCEL READ' ? [] : [...current.steps, canonical];
          try {
            await replayCurrent(ctx, session, current);
            results.push({ line, command: canonical, status: 'ok', output: commandEnvelope({ command: canonical }) });
          } catch (e) {
            current.steps = prior;
            results.push({ line, command: canonical, status: 'engine_error', error: { code: errorCode(e), message: errorMessage(e) } });
          }
          continue;
        }
        if (a.regress || a.logistic) {
          const action = (a.regress ?? a.logistic)!;
          const procedure: 'regress' | 'logistic' = a.regress ? 'regress' : 'logistic';
          try {
            if (current.steps.length > 0 && current.viewSha256 === '') await replayCurrent(ctx, session, current);
            const output = await runModel(ctx, current, procedure, action.spec);
            results.push({ line, command, status: 'ok', may_differ: action.may_differ === true, output });
          } catch (e) {
            results.push({ line, command, status: 'engine_error', may_differ: action.may_differ === true, error: { code: errorCode(e), message: errorMessage(e) } });
          }
          continue;
        }
        if (a.read) {
          const wanted = a.read.target?.name ?? '';
          const target = [...session.datasets.values()].find((d) => d.name.toLowerCase() === wanted.toLowerCase());
          if (!target) {
            results.push({ line, command, status: 'engine_error', error: { code: 'invalid_options', message: `dataset ${wanted} is not open in this session` } });
            continue;
          }
          target.steps = carriedAcrossRead(current.steps);
          target.snapshot = target.sourceSnapshot;
          target.viewSha256 = '';
          target.recipeSha256 = '';
          current = target;
          try {
            await replayCurrent(ctx, session, current);
            results.push({ line, command, status: 'ok', output: commandEnvelope({ dataset_id: current.datasetId, name: current.name }) });
          } catch (e) {
            results.push({ line, command, status: 'engine_error', error: { code: errorCode(e), message: errorMessage(e) } });
          }
          continue;
        }
        if (a.write) {
          pushUnsupported(line, command, null, 'write_dataset is the tool layer\'s only write operation');
          continue;
        }
        if (a.list) {
          if (!ctx.allowRows) {
            results.push({ line, command, status: 'rows_not_allowed', error: rowsError() });
            continue;
          }
          try {
            if (current.steps.length > 0 && current.viewSha256 === '') await replayCurrent(ctx, session, current);
            const bytes = current.steps.length ? current.snapshot : current.sourceSnapshot;
            results.push({ line, command, status: 'ok', output: commandEnvelope(listOutput(bytes, a.list.vars ?? [])) });
          } catch (e) {
            results.push({ line, command, status: 'engine_error', error: { code: errorCode(e), message: errorMessage(e) } });
          }
          continue;
        }
        if (a.procedure) {
          const mapped = procedureOptions(a.procedure, current);
          if (!mapped) {
            pushUnsupported(line, command, null, 'this procedure is not part of the v1.2 tool layer');
            continue;
          }
          for (const key of mapped.unsupported) {
            const row: Record<string, unknown> = { line, command: `${a.procedure.name} option ${key}`, message: 'option is not implemented by the v1.1 interpreter' };
            unsupported.push(row);
          }
          try {
            if (current.steps.length > 0 && current.viewSha256 === '') await replayCurrent(ctx, session, current);
            const { out, receipt, rScript } = runProcedure(ctx.engines, current, mapped.name, mapped.options);
            if ((mapped.name === 'freq' || mapped.name === 'tables') && !ctx.allowRows && isRowLevelResult(mapped.name, out.result)) {
              results.push({ line, command, status: 'rows_not_allowed', may_differ: a.procedure.may_differ === true, error: rowsError() });
            } else {
              const env = envelope(out.result, receipt, explainFor(ctx.engines, current, mapped.name, mapped.options, receipt), out.notes ?? [], rScript);
              results.push({ line, command, status: 'ok', may_differ: a.procedure.may_differ === true, output: env });
            }
          } catch (e) {
            results.push({ line, command, status: 'engine_error', may_differ: a.procedure.may_differ === true, error: { code: errorCode(e), message: errorMessage(e) } });
          }
        }
      }
      const result: Record<string, unknown> = { results, unsupported };
      if (current.steps.length > 0) {
        result.working_view = { content_hash: current.viewSha256, recipe_sha256: current.recipeSha256 };
      }
      return metadataEnvelope(result);
    },
  });
}
