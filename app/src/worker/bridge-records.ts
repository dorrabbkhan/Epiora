// Snapshot row decoding and composite-key diffing for collection-bridge
// re-pulls (v1.2 Task 17a). Rust canonicalises snapshot values; this
// module only pages those canonical rows and applies RecordKeySpec.

import type { ColumnMeta } from '@engine-types/ColumnMeta';
import type { LabelSet } from '@engine-types/LabelSet';
import type { ValueType } from '@import-types/ValueType';
import { importer } from './engines';
import type { CanonicalDiffSource } from './commit-version';
import { RpcError } from './errors';
import type {
  BridgeDatasetDiff,
  BridgeLink,
  RecordKeySpec,
  SchemaChanges,
} from './bridge-types';

const PAGE = 10_000;

interface SnapshotSchema {
  schema: [string, ValueType][];
  meta: ColumnMeta[];
  label_sets: Record<string, LabelSet>;
}

type RowObject = Record<string, unknown>;

export interface SnapshotRows {
  ids: string[];
  json: string[];
  objects: RowObject[];
  schema: [string, ValueType][];
  meta: ColumnMeta[];
  labelSets: Record<string, LabelSet>;
}

export interface FieldChange {
  record_id: string;
  row: number;
  field: string;
  old: unknown;
  new: unknown;
}

export interface InternalDiff {
  added: number[];
  removed: string[];
  changed: FieldChange[];
  schema: SchemaChanges;
  unchanged: boolean;
}

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable((value as RowObject)[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function importError(detail: 'duplicate_key' | 'missing_key', message: string): RpcError {
  return new RpcError('ImportError', detail, message);
}

function keyPart(cell: unknown, required: boolean, line: number): string {
  if (cell === null || cell === undefined) {
    if (required) {
      throw importError('missing_key', `record ${line}: the bridge record key is missing`);
    }
    return '<missing>';
  }
  return stable(cell);
}

function effectiveKeyColumns(
  dataset: string,
  schema: [string, ValueType][],
  key: RecordKeySpec,
  links: BridgeLink[],
): string[] {
  const columns = [key.record, key.event, key.instance].filter(
    (column): column is string => column !== null,
  );
  // XLS repeat rows inherit the parent's canonical record id, so the
  // RecordKeySpec alone is duplicated within a repeat sheet. Append the
  // platform's repeat-row system key when this dataset is a repeat child:
  // ODK's KEY is the repeat-instance path; Kobo's _index is the closest
  // export-row identity the platform emits.
  if (links.some((link) => link.child === dataset && link.kind === 'repeat_group')) {
    const names = new Set(schema.map(([name]) => name));
    for (const candidate of ['KEY', '_index']) {
      if (names.has(candidate) && !columns.includes(candidate)) columns.push(candidate);
    }
  }
  return columns;
}

function recordIds(objects: RowObject[], columns: string[]): string[] {
  const seen = new Map<string, number>();
  return objects.map((object, index) => {
    const line = index + 1;
    const id = columns
      .map((column, keyIndex) => keyPart(object[column], keyIndex === 0, line))
      .join('\u0000');
    const first = seen.get(id);
    if (first !== undefined) {
      throw importError(
        'duplicate_key',
        `records ${first + 1} and ${line}: duplicate bridge record key`,
      );
    }
    seen.set(id, index);
    return id;
  });
}

/** Decodes a bridge snapshot into canonical record JSON and derives
 *  duplicate-checked ids from the bridge key. Row paging uses the
 *  importer's snapshot decoder, so type/tag canonicalisation stays in
 *  Rust; only composite keying is TypeScript. */
export async function readSnapshotRows(
  snapshot: Uint8Array,
  key: RecordKeySpec,
  dataset: string,
  links: BridgeLink[],
): Promise<SnapshotRows> {
  const imp = await importer();
  const rows = imp.snapshotRecords(snapshot, '');
  try {
    const stored = rows.schema() as SnapshotSchema;
    const json: string[] = [];
    for (let start = 0; ; start += PAGE) {
      const batch = rows.recordBatch(start, PAGE) as { json: string[] };
      json.push(...batch.json);
      if (batch.json.length < PAGE) break;
    }
    const objects = json.map((row) => JSON.parse(row) as RowObject);
    const columns = effectiveKeyColumns(dataset, stored.schema, key, links);
    return {
      ids: recordIds(objects, columns),
      json,
      objects,
      schema: stored.schema,
      meta: stored.meta,
      labelSets: stored.label_sets,
    };
  } finally {
    rows.free();
  }
}

function schemaChanges(
  previous: [string, ValueType][],
  next: [string, ValueType][],
): SchemaChanges {
  const prev = new Map(previous);
  const nextMap = new Map(next);
  const out: SchemaChanges = { added_columns: [], removed_columns: [], type_changes: [] };
  for (const [name, type] of previous) {
    const found = nextMap.get(name);
    if (found === undefined) out.removed_columns.push(name);
    else if (found !== type) out.type_changes.push({ column: name, from: type, to: found });
  }
  for (const [name] of next) {
    if (!prev.has(name)) out.added_columns.push(name);
  }
  return out;
}

export function schemaEmpty(schema: SchemaChanges): boolean {
  return (
    schema.added_columns.length === 0 &&
    schema.removed_columns.length === 0 &&
    schema.type_changes.length === 0
  );
}

/** The bridge re-import diff: ids match through RecordKeySpec, fields
 *  compare by canonical Value JSON, and schema-only differences make
 *  the diff non-unchanged exactly like epiora-import's Rust diff. */
export function diffRows(previous: SnapshotRows, next: SnapshotRows): InternalDiff {
  const schema = schemaChanges(previous.schema, next.schema);
  const prevPos = new Map(previous.ids.map((id, index) => [id, index]));
  const nextPos = new Map(next.ids.map((id, index) => [id, index]));
  const prevColumns = new Set(previous.schema.map(([name]) => name));
  const added: number[] = [];
  const changed: FieldChange[] = [];

  for (const [row, id] of next.ids.entries()) {
    const prevRow = prevPos.get(id);
    if (prevRow === undefined) {
      added.push(row);
      continue;
    }
    for (const [field] of next.schema) {
      const fresh = next.objects[row]?.[field] ?? null;
      const old = prevColumns.has(field) ? (previous.objects[prevRow]?.[field] ?? null) : null;
      if (!prevColumns.has(field) && fresh === null) continue;
      if (stable(old) !== stable(fresh)) {
        changed.push({ record_id: id, row, field, old, new: fresh });
      }
    }
  }
  const removed = previous.ids.filter((id) => !nextPos.has(id));
  // Choice label sets are part of the canonical dataset hash. Prompts
  // are not, but they are stored snapshot metadata; either kind of
  // metadata change means the re-pulled form is not unchanged. Such a
  // re-pull is a real new version with zero record-level change entries.
  const metadataChanged =
    stable(previous.meta) !== stable(next.meta) ||
    stable(previous.labelSets) !== stable(next.labelSets);
  return {
    added,
    removed,
    changed,
    schema,
    unchanged:
      !metadataChanged &&
      added.length === 0 &&
      removed.length === 0 &&
      changed.length === 0 &&
      schemaEmpty(schema),
  };
}

export function summarise(diff: InternalDiff): Pick<
  BridgeDatasetDiff,
  'added' | 'removed' | 'changed' | 'schema' | 'unchanged' | 'samples'
> {
  const samples: Record<string, unknown[]> = {};
  for (const change of diff.changed) {
    const list = (samples[change.field] ??= []);
    if (list.length < 20) list.push(change);
  }
  return {
    added: diff.added.length,
    removed: diff.removed.length,
    changed: diff.changed.length,
    schema: diff.schema,
    unchanged: diff.unchanged,
    samples,
  };
}

/** Adapts the computed diff to the canonical write path's paging
 *  callbacks, using the already key-corrected rows of the new version. */
export function diffSourceRows(diff: InternalDiff, rows: SnapshotRows): CanonicalDiffSource {
  return {
    addedCount: diff.added.length,
    changedCount: diff.changed.length,
    removedIds: diff.removed,
    addedBatch: (start, len) => {
      const indexes = diff.added.slice(start, start + len);
      return {
        ids: indexes.map((row) => rows.ids[row]!),
        json: indexes.map((row) => rows.json[row]!),
      };
    },
    changedBatch: (start, len) => diff.changed.slice(start, start + len),
  };
}
