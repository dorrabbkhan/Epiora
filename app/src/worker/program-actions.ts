// Program action form support (v1.1 spec §5.3–6.1): classify SET and
// WRITE forms the app can honestly execute, and materialize LIST output
// from the working view. The runner and the editor's static check share
// this module so neither path silently drops an unsupported form.

import { RpcError } from './errors';
import { gridPage } from './snapshot-codec';

/** LIST output crossing the worker boundary. `shownRows` is capped so
 *  a program cannot paste an unbounded table into the editor output. */
export interface ProgramListOutput {
  columns: string[];
  rows: (string | null)[][];
  totalRows: number;
  shownRows: number;
}

export type SetExecution = 'implemented' | 'note' | 'unsupported';

/** Classify one serialized `Command::Set`. MISSING and PROCESS are
 *  implemented by procedure options/view materialization. DELETED and
 *  SELECT have no effect on numbers and are recorded as notes; the
 *  remaining display/result options are explicit warnings until the UI
 *  implements them. */
export function setExecution(command: unknown): { kind: SetExecution; detail: string } | null {
  if (typeof command !== 'object' || command === null || !('set' in command)) return null;
  const set = (command as { set?: unknown }).set;
  if (typeof set !== 'object' || set === null) return null;
  const key = Object.keys(set)[0];
  if (key === undefined) return null;
  const kind: SetExecution =
    key === 'missing' || key === 'process'
      ? 'implemented'
      : key === 'deleted' || key === 'select'
        ? 'note'
        : 'unsupported';
  return { kind, detail: `SET ${key.toUpperCase()}` };
}

interface WriteTargetJson {
  mode?: unknown;
  format?: unknown;
  target?: unknown;
  vars?: unknown;
}

/** The only WRITE v1.1 can honestly execute through the store:
 *  `REPLACE "EPI7" <the current dataset> *`, meaning a full new version
 *  of the materialized working view. Every other parsed form gets an
 *  explicit warning and writes nothing. */
export function writeFormProblem(target: unknown, currentDatasetName?: string): string | null {
  const w = (typeof target === 'object' && target !== null ? target : {}) as WriteTargetJson;
  const mode = typeof w.mode === 'string' ? w.mode : '';
  if (mode !== 'replace') return `WRITE ${mode === '' ? 'form' : mode.toUpperCase()}`;
  const format = typeof w.format === 'string' ? w.format : '';
  if (format.toUpperCase() !== 'EPI7') return `WRITE format ${format}`;
  const targetName = typeof w.target === 'string' ? w.target : '';
  if (
    currentDatasetName !== undefined &&
    targetName.toLowerCase() !== currentDatasetName.toLowerCase()
  ) {
    return `WRITE target ${targetName}`;
  }
  if (w.vars !== 'all') return 'WRITE variable selection';
  return null;
}

const LIST_ROW_CAP = 100;

function selectedColumns(pageColumns: string[], vars: string[]): string[] {
  if (vars.length === 0 || vars[0] === '*') {
    const except = new Set(
      vars[0] === '*' && vars[1] === 'EXCEPT'
        ? vars.slice(2).map((name) => name.toUpperCase())
        : [],
    );
    return pageColumns.filter((name) => !except.has(name.toUpperCase()));
  }
  return vars.map((name) => {
    const found = pageColumns.find((column) => column.toUpperCase() === name.toUpperCase());
    if (found === undefined) {
      throw new RpcError(
        'EngineError',
        'unknown_variable',
        `LIST variable ${name} is not in the working view`,
      );
    }
    return found;
  });
}

/** Materialize the first `LIST_ROW_CAP` rows of the working view for a
 *  LIST action, preserving explicit variable order and the snapshot's
 *  own order for `*`/EXCEPT forms. */
export function listOutput(view: Uint8Array, vars: string[]): ProgramListOutput {
  const page = gridPage(view, 0, LIST_ROW_CAP);
  const pageColumns = page.columns.map((column) => column.name);
  const columns = selectedColumns(pageColumns, vars);
  const indexes = columns.map((name) => pageColumns.indexOf(name));
  return {
    columns,
    rows: page.rows.map((row) => indexes.map((index) => row[index] ?? null)),
    totalRows: page.total,
    shownRows: page.rows.length,
  };
}
