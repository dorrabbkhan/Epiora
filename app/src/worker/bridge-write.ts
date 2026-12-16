// Store writes for collection-bridge imports (v1.2 Task 17a). Every
// dataset version goes through the canonical v0.3 records/changes path;
// bridge provenance lives in the dataset settings composite and the
// import report row, never in a new schema branch.

import type { ImportProgress } from './api';
import { writeCommittedVersion } from './commit-version';
import {
  diffSourceRows,
  readSnapshotRows,
  type InternalDiff,
  type SnapshotRows,
} from './bridge-records';
import { serializeSettings, storedSettings } from './snapshots';
import * as datasets from '../store/repo/datasets';
import * as legacyRepo from '../store/repo/legacy';
import type { Tx } from '../store/types';
import type { BridgeLink, BridgeMappedDataset, BridgeVersionWrite, RecordKeySpec } from './bridge-types';
import type { BridgePreviewState } from './importer';

export interface StoredBridgeSettings {
  source: 'bridge';
  platform: string;
  groupId: string;
  rootDataset: string;
  dataset: string;
  key: RecordKeySpec;
  links: BridgeLink[];
  report: Record<string, unknown>;
  formName: string;
  exportName: string;
}

export function bridgeSettingsOf(dataset: datasets.Dataset): StoredBridgeSettings | null {
  const value = storedSettings(dataset) as Partial<StoredBridgeSettings> | null;
  if (
    value !== null &&
    value.source === 'bridge' &&
    typeof value.groupId === 'string' &&
    typeof value.dataset === 'string' &&
    typeof value.rootDataset === 'string'
  ) {
    return value as StoredBridgeSettings;
  }
  return null;
}

export function settingsFor(
  state: BridgePreviewState,
  groupId: string,
  rootDataset: string,
  dataset: string,
): StoredBridgeSettings {
  return {
    source: 'bridge',
    platform: state.input.platform,
    groupId,
    rootDataset,
    dataset,
    key: state.mapped.key,
    links: state.mapped.links,
    report: state.mapped.report,
    formName: state.input.formName,
    exportName: state.input.exportName,
  };
}

interface WriteBridgeInput {
  tx: Tx;
  state: BridgePreviewState;
  datasetId: string;
  version: number;
  now: string;
  incoming: BridgeMappedDataset;
  rows?: SnapshotRows;
  groupId: string;
  rootDataset: string;
  diff: InternalDiff | null;
  checkCancel: () => Promise<void>;
  emit: (stage: ImportProgress['stage'], done: number, total: number) => void;
}

/** Writes one mapped bridge dataset version. Snapshot-v2 metadata is
 *  persisted in the settings composite so the ordinary rebuild path can
 *  recreate byte-identical snapshots. */
export async function writeBridgeVersion(input: WriteBridgeInput): Promise<void> {
  const rows =
    input.rows ??
    (await readSnapshotRows(
      input.incoming.snapshot,
      input.state.mapped.key,
      input.incoming.name,
      input.state.mapped.links,
    ));
  const settings = settingsFor(input.state, input.groupId, input.rootDataset, input.incoming.name);
  const snapshotMeta =
    rows.meta.length === 0 ? undefined : { meta: rows.meta, labelSets: rows.labelSets };
  await writeCommittedVersion({
    tx: input.tx,
    datasetId: input.datasetId,
    version: input.version,
    now: input.now,
    sourceName: input.state.input.exportName,
    sourceSha256: input.state.exportSha256,
    importSettings: JSON.stringify(settings),
    coercions: '{}',
    serializedSettings: serializeSettings(settings, rows.schema, snapshotMeta),
    rows: {
      rowCount: rows.json.length,
      recordBatch: (start, len) => ({
        ids: rows.ids.slice(start, start + len),
        json: rows.json.slice(start, start + len),
      }),
    },
    diff: input.diff === null ? null : diffSourceRows(input.diff, rows),
    contentHash: input.incoming.contentHash,
    snapshot: () => input.incoming.snapshot,
    checkCancel: input.checkCancel,
    emit: input.emit,
  });
}

/** Stores single-key repeat links in the existing dataset_links table.
 *  Composite REDCap links remain complete in the bridge import report
 *  and settings; the v1.1 RELATE table has only scalar key columns. */
export async function insertLinks(
  tx: Tx,
  projectId: string,
  links: BridgeLink[],
): Promise<void> {
  const existing = new Set(
    (await legacyRepo.links(tx, projectId)).map((link) =>
      [link.parentDataset, link.childDataset, link.parentKey, link.childKey].join('\u0000'),
    ),
  );
  for (const link of links) {
    if (link.parent_key.length !== 1 || link.child_key.length !== 1) continue;
    const parentKey = link.parent_key[0]!;
    const childKey = link.child_key[0]!;
    const identity = [link.parent, link.child, parentKey, childKey].join('\u0000');
    if (existing.has(identity)) continue;
    await legacyRepo.insertLink(tx, {
      projectId,
      parentDataset: link.parent,
      childDataset: link.child,
      childKey,
      parentKey,
      kind: 'grid',
    });
    existing.add(identity);
  }
}

/** Appends the bridge import report to the existing migration-report
 *  journal. The report is metadata-only: schema/link/coercion outcomes,
 *  never export rows or credentials. */
export async function insertReport(
  tx: Tx,
  projectId: string,
  state: BridgePreviewState,
  versions: BridgeVersionWrite[],
  missing: string[],
): Promise<void> {
  const latest = await legacyRepo.latestMigrationReport(tx, projectId);
  await legacyRepo.insertMigrationReport(tx, {
    projectId,
    version: (latest?.version ?? 0) + 1,
    json: JSON.stringify({
      kind: 'bridge_import',
      platform: state.input.platform,
      formName: state.input.formName,
      exportName: state.input.exportName,
      formSha256: state.formSha256,
      exportSha256: state.exportSha256,
      key: state.mapped.key,
      links: state.mapped.links,
      report: state.mapped.report,
      versions,
      missing,
    }),
  });
}
