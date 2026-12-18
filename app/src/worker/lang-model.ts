// REGRESS/LOGISTIC program-action execution (v1.2 Task 6): the
// lazily loaded model binding consumes the materialized working view
// as canonical snapshot bytes. Its `dataset` context sidecar supplies
// the id/version the snapshot format deliberately omits, so receipt
// construction is the same v2/v4 path as the core procedures. Task 9
// reuses the same snapshot runner for a direct procedure action or
// rerun on a stored dataset version.

import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { ProcOutput } from '@engine-types/ProcOutput';
import type { Term } from '@engine-types/Term';
import type { WorkingViewStamp } from '@engine-types/WorkingViewStamp';
import { model } from './engines';
import { recipeTextOf, replaySession, type SessionMem } from './lang';
import type { RunRecord } from './api-types';
import * as projects from '../store/repo/projects';
import * as runs from '../store/repo/runs';
import type { Store } from '../store/types';

/** The `working_view` stamp procedures on a session carry (spec
 *  §5.2, receipt v4): source stamp + recipe + view hash. */
export function workingViewStamp(s: SessionMem): WorkingViewStamp {
  return {
    source: { id: s.datasetId, version: s.sourceVersion, sha256: s.sourceSha256 },
    recipe_text: recipeTextOf(s),
    recipe_sha256: s.recipeSha256,
    view_sha256: s.viewSha256,
  };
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

function termText(term: Term): string {
  if ('Var' in term) return spellVar(term.Var);
  if ('Level' in term) return `${spellIdent(term.Level.var)}=${term.Level.level}`;
  return term.Interaction.map(termText).join('*');
}

/** A canonical, re-parseable REGRESS/LOGISTIC spelling. Explicit
 *  `PVALUE` is retained because the spec stores only the normalized
 *  confidence level, not whether the source spelled it. */
export function regressionCommand(
  procedure: 'regress' | 'logistic',
  spec: ModelSpec,
): string {
  const words = [
    procedure.toUpperCase(),
    spellIdent(spec.dependent),
    '=',
    ...spec.terms.map(termText),
  ];
  if (spec.weight !== null) words.push(`WEIGHTVAR=${spellIdent(spec.weight)}`);
  if (!spec.intercept) words.push('NOINTERCEPT');
  words.push(`PVALUE=${spec.conf}`);
  return words.join(' ');
}

export interface ModelSnapshotRun {
  projectId: string;
  datasetId: string;
  datasetVersion: number;
  snapshot: Uint8Array;
  workingView: WorkingViewStamp | null;
  procedure: 'regress' | 'logistic';
  spec: ModelSpec;
  mayDiffer: boolean;
}

/** Run one typed regression specification on canonical snapshot bytes
 *  and persist its run row. The model module is loaded only when this
 *  path first executes. */
export async function runModelOnSnapshot(
  store: Store,
  input: ModelSnapshotRun,
): Promise<RunRecord> {
  const modelWasm = await model();
  const project = (await projects.list(store)).find((p) => p.id === input.projectId);
  const ctx = {
    timestamp: new Date().toISOString(),
    project: { id: input.projectId, name: project?.name ?? input.projectId },
    working_view: input.workingView,
    dataset: { id: input.datasetId, version: input.datasetVersion },
  };
  const specJson = JSON.stringify(input.spec);
  const ctxJson = JSON.stringify(ctx);
  const text = input.procedure === 'regress'
    ? modelWasm.regress(input.snapshot, specJson, ctxJson)
    : modelWasm.logistic(input.snapshot, specJson, ctxJson);
  const out = JSON.parse(text) as ProcOutput<LinearResult | LogisticResult>;
  const row = await runs.insert(store, {
    projectId: input.projectId,
    procedure: input.procedure,
    options: specJson,
    datasetId: input.datasetId,
    datasetVersion: input.datasetVersion,
    result: JSON.stringify(out.result),
    receipt: JSON.stringify(out.receipt),
    receiptHash: out.receipt.receipt_sha256,
    command:
      regressionCommand(input.procedure, input.spec) +
      (input.mayDiffer ? '\n* Epiora: may differ from Epi Info' : ''),
    notes: JSON.stringify(out.notes),
    now: new Date().toISOString(),
  });
  return {
    id: row.id,
    projectId: row.projectId,
    datasetId: row.datasetId,
    version: row.datasetVersion,
    procedure: input.procedure,
    options: JSON.parse(row.options) as ModelSpec,
    result: JSON.parse(row.result) as LinearResult | LogisticResult,
    receipt: JSON.parse(row.receipt),
    receiptSha256: row.receiptHash,
    command: row.command ?? '',
    notes: JSON.parse(row.notes ?? '[]'),
    createdAt: row.createdAt,
    newerVersion: null,
  };
}

/** Run one typed regression planner action on the materialized view
 *  and persist its run row. */
export async function runModelOnView(
  store: Store,
  s: SessionMem,
  procedure: 'regress' | 'logistic',
  spec: ModelSpec,
  mayDiffer: boolean,
): Promise<RunRecord> {
  if (s.view === null) await replaySession(store, s);
  return runModelOnSnapshot(store, {
    projectId: s.projectId,
    datasetId: s.datasetId,
    datasetVersion: s.sourceVersion,
    snapshot: s.view!,
    workingView: s.steps.length === 0 ? null : workingViewStamp(s),
    procedure,
    spec,
    mayDiffer,
  });
}
