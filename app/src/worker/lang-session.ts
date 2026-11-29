// Program runs and the working view's write path (v1.1 plan Task 13,
// spec §5–6): `runProgram` walks a `planProgram` action list —
// cleaning actions extend the session recipe (via `printCommand`,
// the same canonicalization `applyCommand` uses), procedures run on
// the materialized working view through the core engine with a
// `working_view` RunContext stamp (receipt v4) and land in `runs`,
// WRITE writes the view as a new dataset version. Session state
// lives in `./lang`.

import { engine, importer, lang } from './engines';
import { rpc } from './errors';
import { gridPage } from './snapshot-codec';
import { writeLegacyVersion } from './legacy-records';
import {
  getSessionMem,
  persistSession,
  recipeTextOf,
  replaySession,
  type DatasetVersion,
  type ProgramEvent,
  type ProgramRun,
  type SessionMem,
} from './lang';
import { readSession } from './lang-read';
import { storePermanentDefine } from './lang-permanent';
import * as datasets from '../store/repo/datasets';
import * as legacy from '../store/repo/legacy';
import * as projects from '../store/repo/projects';
import * as records from '../store/repo/records';
import * as runs from '../store/repo/runs';
import type { ProcOutput } from '@engine-types/ProcOutput';
import type { RunRecord } from './api';
import type { Store } from '../store/types';
import type { FreqResult } from '@engine-types/FreqResult';
import type { FreqOptions } from '@engine-types/FreqOptions';
import type { TablesOptions } from '@engine-types/TablesOptions';
import type { MeansOptions } from '@engine-types/MeansOptions';
import type { TablesResult } from '@engine-types/TablesResult';
import type { MeansResult } from '@engine-types/MeansResult';

interface ActionJson {
  manage?: { line?: number; command?: unknown };
  procedure?: {
    line: number;
    name: string;
    options: { vars?: string[]; opts?: Record<string, unknown>; all?: boolean; except?: string[] };
    may_differ?: boolean;
  };
  read?: { line?: number; target?: { name?: string } };
  write?: { line?: number };
  list?: { line?: number; vars?: string[] };
  unsupported?: { line: number; text?: string; command?: string; target_version?: string | null };
  note?: { line: number; text: string };
}

/** `runProgram(sessionId, text, onEvent)` — plans the program and
 *  walks its actions: `manage` extends the recipe, `procedure` runs
 *  on the materialized working view with the `working_view` stamp,
 *  `write` stores the view as a new version, `read`/`list`/`note`/
 *  `unsupported` surface as events. */
export async function runProgram(
  store: Store,
  sessionId: string,
  text: string,
  onEvent: (e: ProgramEvent) => void,
): Promise<ProgramRun> {
  const s = getSessionMem(sessionId);
  const langWasm = await lang();
  const saved = await legacy.programs(store, s.projectId);
  const programSource = Object.fromEntries(saved.map((p) => [p.name, p.text]));
  const actions = langWasm.planProgramWithSource(text, programSource) as unknown[];
  const events: ProgramEvent[] = [];
  const emit = (e: ProgramEvent) => {
    events.push(e);
    onEvent(e);
  };
  for (const a of actions as ActionJson[]) {
    const line =
      a.manage?.line ??
      a.procedure?.line ??
      a.read?.line ??
      a.write?.line ??
      a.list?.line ??
      a.unsupported?.line ??
      a.note?.line ??
      0;
    if (a.manage !== undefined) {
      const canonical = langWasm.printCommand(a.manage.command);
      const prior = s.steps;
      // `CANCEL READ` closes the working view and discards the
      // recipe — the steps clear, the command is never stored
      // (plan Task 13b).
      s.steps = canonical === 'CANCEL READ' ? [] : [...s.steps, canonical];
      try {
        await replaySession(store, s);
      } catch (e) {
        s.steps = prior;
        throw e;
      }
      await storePermanentDefine(store, s, a.manage.command, canonical);
      emit({ kind: 'action', line, detail: canonical });
    } else if (a.procedure !== undefined) {
      emit({ kind: 'action', line, detail: a.procedure.name });
      const run = await runProcedure(
        store,
        s,
        a.procedure,
        a.procedure.may_differ === true,
        emit,
      );
      emit({ kind: 'run', line, detail: a.procedure.name, run });
    } else if (a.write !== undefined) {
      await writeSessionTo(store, s);
      emit({ kind: 'action', line, detail: 'WRITE' });
    } else if (a.unsupported !== undefined) {
      emit({
        kind: 'unsupported',
        line,
        detail: a.unsupported.command ?? a.unsupported.text ?? '',
      });
    } else if (a.note !== undefined) {
      emit({ kind: 'note', line, detail: a.note.text });
    } else if (a.read !== undefined) {
      const name = a.read.target?.name ?? '';
      await readSession(store, s, name);
      emit({ kind: 'action', line, detail: `READ ${name}` });
    } else {
      emit({ kind: 'note', line, detail: JSON.stringify(a) });
    }
  }
  await persistSession(store, s, sessionId);
  return {
    events,
    state: {
      sessionId,
      steps: [...s.steps],
      recipeText: recipeTextOf(s),
      viewSha256: s.viewSha256,
      recipeSha256: s.recipeSha256,
    },
  };
}

/** The `working_view` stamp procedures on a session carry (spec
 *  §5.2, receipt v4): source stamp + recipe + view hash. */
function workingViewStamp(s: SessionMem): Record<string, unknown> {
  return {
    source: { id: s.datasetId, version: s.sourceVersion, sha256: s.sourceSha256 },
    recipe_text: recipeTextOf(s),
    recipe_sha256: s.recipeSha256,
    view_sha256: s.viewSha256,
  };
}

/** Run an already-canonical procedure options object on the
 *  materialized working view and persist its receipt v4 run. */
async function runProcedureOnView(
  store: Store,
  s: SessionMem,
  procedure: 'freq' | 'tables' | 'means',
  options: FreqOptions | TablesOptions | MeansOptions,
  mayDiffer: boolean,
): Promise<RunRecord> {
  const eng = await engine();
  const handle = eng.datasetFromSnapshot(s.datasetId, s.sourceVersion, s.view!);
  try {
    const project = (await projects.list(store)).find((p) => p.id === s.projectId);
    const ctx = {
      timestamp: new Date().toISOString(),
      project: { id: s.projectId, name: project?.name ?? s.projectId },
      working_view: s.steps.length === 0 ? null : workingViewStamp(s),
    };
    const out =
      procedure === 'freq'
        ? (eng.freq(handle, options, ctx) as ProcOutput<FreqResult>)
        : procedure === 'means'
          ? (eng.means(handle, options, ctx) as ProcOutput<MeansResult>)
          : (eng.tables(handle, options, ctx) as ProcOutput<TablesResult>);
    const row = await runs.insert(store, {
      projectId: s.projectId,
      procedure,
      options: JSON.stringify(options),
      datasetId: s.datasetId,
      datasetVersion: s.sourceVersion,
      result: JSON.stringify(out.result),
      receipt: JSON.stringify(out.receipt),
      receiptHash: out.receipt.receipt_sha256,
      command:
        eng.epiInfoCommand(procedure, options) +
        (mayDiffer ? "\n* Epiora: may differ from Epi Info" : ""),
      notes: JSON.stringify(out.notes),
      now: new Date().toISOString(),
    });
    return {
      id: row.id,
      projectId: row.projectId,
      datasetId: row.datasetId,
      version: row.datasetVersion,
      procedure,
      options: JSON.parse(row.options),
      result: JSON.parse(row.result),
      receipt: JSON.parse(row.receipt),
      receiptSha256: row.receiptHash,
      command: row.command ?? '',
      notes: JSON.parse(row.notes ?? '[]'),
      createdAt: row.createdAt,
      newerVersion: null,
    };
  } finally {
    handle.free();
  }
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

/** Map an action's procedure name + register options onto
 *  `freq`/`tables`/`means` on the materialized view. Register keys
 *  arrive upper-case; every key is either assigned to its typed engine
 *  field or surfaced as an unsupported-option warning — never spread. */
async function runProcedure(
  store: Store,
  s: SessionMem,
  proc: NonNullable<ActionJson['procedure']>,
  mayDiffer: boolean,
  emit: (e: ProgramEvent) => void,
): Promise<RunRecord> {
  const name = proc.name.toLowerCase();
  const vars = proc.options.vars ?? [];
  const raw = (proc.options.opts ?? {}) as Record<string, unknown>;
  const unsupported = (key: string) => {
    emit({
      kind: 'unsupported',
      line: proc.line,
      detail: `${proc.name} option ${key}`,
    });
  };
  let stratify: string[] = [];
  let includeMissing = false;
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'STRATAVAR') {
      const names = optionNames(value);
      if (name === 'means' || names.length === 0) {
        unsupported(key);
      } else {
        stratify = names;
      }
    } else if (key === 'INCLUDEMISSING' || key === 'INCLUDE_MISSING') {
      const parsed = optionBoolean(value);
      if (parsed === null) unsupported(key);
      else includeMissing = parsed;
    } else {
      unsupported(key);
    }
  }

  let procedure: 'freq' | 'tables' | 'means';
  let options: FreqOptions | TablesOptions | MeansOptions;
  if (name === 'freq') {
    procedure = 'freq';
    const excluded = new Set((proc.options.except ?? []).map((v) => v.toUpperCase()));
    const variables = proc.options.all === true
      ? gridPage(s.view!, 0, 0).columns
          .map((c) => c.name)
          .filter((v) => !excluded.has(v.toUpperCase()))
      : vars;
    options = {
      variables,
      stratify_by: stratify[0] ?? null,
      include_missing: includeMissing,
      ci_method: 'clopper_pearson',
    };
    if (stratify.length > 1) unsupported('STRATAVAR');
  } else if (name === 'means') {
    procedure = 'means';
    options = {
      variable: vars[0] ?? '',
      group_by: vars[1] ?? null,
      include_missing: includeMissing,
    };
  } else {
    procedure = 'tables';
    options = {
      exposure: { name: vars[0] ?? '', levels: null },
      outcome: { name: vars[1] ?? vars[0] ?? '', levels: null },
      stratify_by: stratify,
      include_missing: includeMissing,
    };
  }
  return runProcedureOnView(store, s, procedure, options, mayDiffer);
}

/** Dialog-run procedures use the same view path as `runProgram` when
 *  a recipe exists, preserving exact dialog options (include-missing
 *  and TABLES levels) that the command grammar cannot express. */
export async function runSessionProcedure(
  store: Store,
  sessionId: string,
  procedure: 'freq' | 'tables' | 'means',
  options: FreqOptions | TablesOptions | MeansOptions,
): Promise<RunRecord> {
  const s = getSessionMem(sessionId);
  if (s.view === null) await replaySession(store, s);
  return runProcedureOnView(store, s, procedure, options, false);
}

/** The record key a WRITE can honestly carry into the canonical
 *  records table: the dataset's key column while it still exists and
 *  is usable in the materialized view, otherwise row position. */
async function writeKeyColumn(view: Uint8Array, datasetKey: string): Promise<string> {
  let column: string | null = null;
  try {
    const parsed = JSON.parse(datasetKey) as unknown;
    if (typeof parsed === 'object' && parsed !== null && 'column' in parsed) {
      const name = (parsed as { column?: { name?: unknown } }).column?.name;
      column = typeof name === 'string' ? name : null;
    }
  } catch {
    column = null;
  }
  if (column === null) return '';
  const imp = await importer();
  try {
    const probe = imp.snapshotRecords(view, column);
    probe.free();
    return column;
  } catch {
    return '';
  }
}

/** `WRITE`'s store step: the materialized working view becomes a new
 *  version of the session's dataset through the same canonical
 *  records/changes/imports path every import uses. The rewrite clears
 *  the prior current-record rows inside the same transaction; every
 *  materialized row is then written as this version's canonical state.
 *  The version's `imports.settings` row is the provenance record —
 *  source stamp, canonical recipe text and both hashes. */
async function writeSessionTo(store: Store, s: SessionMem): Promise<DatasetVersion> {
  if (s.view === null) {
    await replaySession(store, s);
  }
  const view = s.view!;
  const d = await datasets.get(store, s.datasetId);
  if (d === null) throw rpc('not_found', `dataset ${s.datasetId} does not exist`);
  const version = d.currentVersion + 1;
  const now = new Date().toISOString();
  const keyColumn = await writeKeyColumn(view, d.key);
  const key = keyColumn === '' ? 'row_position' : { column: { name: keyColumn } };
  const recipeText = recipeTextOf(s);
  const provenance = {
    source: 'working_view',
    key,
    source_dataset: { id: s.datasetId, version: s.sourceVersion, sha256: s.sourceSha256 },
    recipe_text: recipeText,
    recipe_sha256: s.recipeSha256,
    view_sha256: s.viewSha256,
  };
  await store.transaction(async (tx) => {
    await records.clearAll(tx, s.datasetId);
    await writeLegacyVersion({
      tx,
      datasetId: s.datasetId,
      version,
      now,
      sourceName: s.datasetName,
      sourceSha256: s.viewSha256,
      snapshot: view,
      rowCount: gridPage(view, 0, 0).total,
      contentHash: s.viewSha256,
      keyColumn,
      diff: null,
      settings: { source: 'working_view', key },
      importSettingsJson: JSON.stringify(provenance),
      checkCancel: async () => {},
    });
  });
  return { datasetId: s.datasetId, version, contentHash: s.viewSha256 };
}

/** `writeSession(sessionId)` — the RPC surface for `runProgram`'s
 *  internal `writeSessionTo`. */
export async function writeSession(store: Store, sessionId: string): Promise<DatasetVersion> {
  return writeSessionTo(store, getSessionMem(sessionId));
}
