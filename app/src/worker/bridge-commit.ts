// Collection-bridge commit planning (v1.2 Task 17a, spec §6.3). One
// bridge import is a group of root + child datasets; a re-pull diffs
// every member and writes changed/new members in one transaction.

import type { ImportProgress } from './api';
import {
  cancelScopeRequested,
  clearCancelScope,
  consumeBridgePreview,
  getBridgePreview,
  registerCancelScope,
  throwWhenCancelled,
  type BridgePreviewState,
} from './importer';
import {
  diffRows,
  readSnapshotRows,
  schemaEmpty,
  stable,
  summarise,
  type InternalDiff,
  type SnapshotRows,
} from './bridge-records';
import {
  bridgeSettingsOf,
  insertLinks,
  insertReport,
  writeBridgeVersion,
  type StoredBridgeSettings,
} from './bridge-write';
import { rpc } from './errors';
import { loadEntry } from './snapshots';
import * as datasets from '../store/repo/datasets';
import type { Store, Tx } from '../store/types';
import type {
  BridgeCommitResult,
  BridgeCommitTarget,
  BridgeDatasetDiff,
  BridgeDiff,
  BridgeMappedDataset,
  BridgeVersionWrite,
} from './bridge-types';

interface ExistingPlan {
  kind: 'existing';
  incoming: BridgeMappedDataset;
  row: datasets.Dataset;
  rows: SnapshotRows;
  diff: InternalDiff;
}

interface NewPlan {
  kind: 'new';
  incoming: BridgeMappedDataset;
}

interface MissingPlan {
  kind: 'missing';
  row: datasets.Dataset;
}

type PlanItem = ExistingPlan | NewPlan | MissingPlan;

interface RefreshPlan {
  projectId: string;
  rootDatasetId: string;
  settings: StoredBridgeSettings;
  items: PlanItem[];
}

function refreshResult(
  plan: RefreshPlan,
  unchanged: boolean,
  versions: BridgeVersionWrite[],
): BridgeCommitResult {
  return { projectId: plan.projectId, rootDatasetId: plan.rootDatasetId, unchanged, versions };
}

async function computeRefreshPlan(
  store: Store,
  state: BridgePreviewState,
  datasetId: string,
): Promise<RefreshPlan> {
  const target = await datasets.get(store, datasetId);
  if (target === null) throw rpc('not_found', `dataset ${datasetId} does not exist`);
  const settings = bridgeSettingsOf(target);
  if (settings === null) {
    throw rpc('reimport_source_mismatch', `dataset ${datasetId} is not a bridge import`);
  }
  if (settings.platform !== state.input.platform) {
    throw rpc('reimport_source_mismatch', 'the bridge export platform does not match');
  }
  const root = state.mapped.datasets[0];
  if (root === undefined || root.name !== settings.rootDataset) {
    throw rpc('reimport_source_mismatch', 'the bridge export root dataset does not match');
  }
  if (stable(settings.key) !== stable(state.mapped.key)) {
    throw rpc('reimport_source_mismatch', 'the bridge export record key does not match');
  }

  const members = (await datasets.listByProject(store, target.projectId)).filter(
    (dataset) => bridgeSettingsOf(dataset)?.groupId === settings.groupId,
  );
  const byName = new Map(members.map((dataset) => [dataset.name, dataset]));
  const items: PlanItem[] = [];
  for (const incoming of state.mapped.datasets) {
    const row = byName.get(incoming.name);
    if (row === undefined) {
      items.push({ kind: 'new', incoming });
      continue;
    }
    const previousBytes = await loadEntry(store, row.id, row.currentVersion);
    const previous = await readSnapshotRows(
      previousBytes.bytes,
      state.mapped.key,
      incoming.name,
      state.mapped.links,
    );
    const next = await readSnapshotRows(
      incoming.snapshot,
      state.mapped.key,
      incoming.name,
      state.mapped.links,
    );
    items.push({
      kind: 'existing',
      incoming,
      row,
      rows: next,
      diff: diffRows(previous, next),
    });
  }
  const incomingNames = new Set(state.mapped.datasets.map((dataset) => dataset.name));
  for (const row of members) {
    if (!incomingNames.has(row.name)) items.push({ kind: 'missing', row });
  }
  const rootRow = members.find((dataset) => dataset.name === settings.rootDataset) ?? target;
  return {
    projectId: target.projectId,
    rootDatasetId: rootRow.id,
    settings,
    items,
  };
}

function emptySchema() {
  return { added_columns: [], removed_columns: [], type_changes: [] };
}

function diffPreview(plan: RefreshPlan): BridgeDiff {
  const out: BridgeDatasetDiff[] = [];
  for (const item of plan.items) {
    if (item.kind === 'existing') {
      out.push({
        name: item.incoming.name,
        datasetId: item.row.id,
        status: item.diff.unchanged ? 'unchanged' : 'changed',
        ...summarise(item.diff),
      });
    } else if (item.kind === 'new') {
      out.push({
        name: item.incoming.name,
        datasetId: null,
        status: 'new',
        added: item.incoming.rowCount,
        removed: 0,
        changed: 0,
        schema: emptySchema(),
        unchanged: false,
        samples: {},
      });
    } else {
      out.push({
        name: item.row.name,
        datasetId: item.row.id,
        status: 'missing',
        added: 0,
        removed: 0,
        changed: 0,
        schema: emptySchema(),
        // A dataset absent from the new export is a structural change
        // even though Epiora deliberately keeps its committed rows.
        unchanged: false,
        samples: {},
      });
    }
  }
  return { unchanged: out.every((item) => item.unchanged), datasets: out };
}

/** The pre-commit bridge re-pull diff, grouped across every dataset
 *  belonging to the same committed bridge import. */
export async function diffBridge(
  store: Store,
  previewId: string,
  datasetId: string,
): Promise<BridgeDiff> {
  return diffPreview(await computeRefreshPlan(store, getBridgePreview(previewId), datasetId));
}

function hasUnacceptedSchemaChange(plan: RefreshPlan): boolean {
  return plan.items.some(
    (item) => item.kind === 'existing' && !item.diff.unchanged && !schemaEmpty(item.diff.schema),
  );
}

function emitProgress(onProgress: (p: ImportProgress) => void) {
  return (stage: ImportProgress['stage'], done: number, total: number) => {
    try {
      onProgress({ stage, done, total });
    } catch {
      // A released progress proxy must not fail the import.
    }
  };
}

async function commitInitial(
  store: Store,
  state: BridgePreviewState,
  projectId: string,
  checkCancel: () => Promise<void>,
  emit: (stage: ImportProgress['stage'], done: number, total: number) => void,
): Promise<BridgeCommitResult> {
  const now = new Date().toISOString();
  return store.transaction(async (tx) => {
    const groupId = crypto.randomUUID();
    const root = state.mapped.datasets[0]!;
    const writes: BridgeVersionWrite[] = [];
    const ids = new Map<string, string>();
    for (const incoming of state.mapped.datasets) {
      await checkCancel();
      const row = await datasets.create(
        tx,
        {
          projectId,
          name: incoming.name,
          key: JSON.stringify(state.mapped.key),
          settings: '{}',
        },
        now,
      );
      await writeBridgeVersion({
        tx,
        state,
        datasetId: row.id,
        version: 1,
        now,
        incoming,
        groupId,
        rootDataset: root.name,
        diff: null,
        checkCancel,
        emit,
      });
      ids.set(incoming.name, row.id);
      writes.push({ datasetId: row.id, name: incoming.name, version: 1, status: 'created' });
    }
    await insertLinks(tx, projectId, state.mapped.links);
    await insertReport(tx, projectId, state, writes, []);
    return {
      projectId,
      rootDatasetId: ids.get(root.name)!,
      unchanged: false,
      versions: writes,
    };
  });
}

async function writeRefreshItem(
  tx: Tx,
  state: BridgePreviewState,
  plan: RefreshPlan,
  item: ExistingPlan | NewPlan,
  now: string,
  checkCancel: () => Promise<void>,
  emit: (stage: ImportProgress['stage'], done: number, total: number) => void,
): Promise<BridgeVersionWrite> {
  if (item.kind === 'new') {
    const row = await datasets.create(
      tx,
      {
        projectId: plan.projectId,
        name: item.incoming.name,
        key: JSON.stringify(state.mapped.key),
        settings: '{}',
      },
      now,
    );
    await writeBridgeVersion({
      tx,
      state,
      datasetId: row.id,
      version: 1,
      now,
      incoming: item.incoming,
      groupId: plan.settings.groupId,
      rootDataset: plan.settings.rootDataset,
      diff: null,
      checkCancel,
      emit,
    });
    return { datasetId: row.id, name: item.incoming.name, version: 1, status: 'created' };
  }

  const version = item.row.currentVersion + 1;
  await writeBridgeVersion({
    tx,
    state,
    datasetId: item.row.id,
    version,
    now,
    incoming: item.incoming,
    rows: item.rows,
    groupId: plan.settings.groupId,
    rootDataset: plan.settings.rootDataset,
    diff: item.diff,
    checkCancel,
    emit,
  });
  return { datasetId: item.row.id, name: item.incoming.name, version, status: 'changed' };
}

async function commitRefresh(
  store: Store,
  state: BridgePreviewState,
  datasetId: string,
  acceptSchemaChanges: boolean,
  checkCancel: () => Promise<void>,
  emit: (stage: ImportProgress['stage'], done: number, total: number) => void,
): Promise<BridgeCommitResult> {
  const plan = await computeRefreshPlan(store, state, datasetId);
  if (!acceptSchemaChanges && hasUnacceptedSchemaChange(plan)) {
    throw rpc('schema_change_unaccepted', 'bridge re-pull changes the dataset schema');
  }
  const writes = plan.items.filter(
    (item): item is ExistingPlan | NewPlan =>
      item.kind === 'new' || (item.kind === 'existing' && !item.diff.unchanged),
  );
  const missingNames = plan.items
    .filter((item) => item.kind === 'missing')
    .map((item) => item.row.name);
  if (writes.length === 0) {
    if (missingNames.length === 0) {
      return refreshResult(plan, true, []);
    }
    // No member can be versioned when every difference is an absent
    // child dataset, but the pull itself was not unchanged: record the
    // missing members in the metadata-only report journal atomically.
    return store.transaction(async (tx) => {
      await insertReport(tx, plan.projectId, state, [], missingNames);
      return refreshResult(plan, false, []);
    });
  }

  const now = new Date().toISOString();
  return store.transaction(async (tx) => {
    const written: BridgeVersionWrite[] = [];
    for (const item of writes) {
      await checkCancel();
      written.push(await writeRefreshItem(tx, state, plan, item, now, checkCancel, emit));
    }
    await insertLinks(tx, plan.projectId, state.mapped.links);
    await insertReport(tx, plan.projectId, state, written, missingNames);
    return refreshResult(plan, false, written);
  });
}

/** Commits a bridge preview either as a new import group in a project
 *  or as a re-pull of the group `datasetId` belongs to. An unchanged
 *  re-pull writes no version, imports row or report row. */
export async function commitBridge(
  store: Store,
  previewId: string,
  target: BridgeCommitTarget,
  acceptSchemaChanges: boolean,
  onProgress: (p: ImportProgress) => void,
): Promise<BridgeCommitResult> {
  const state = getBridgePreview(previewId);
  registerCancelScope(previewId);
  const checkCancel = () => throwWhenCancelled(() => cancelScopeRequested(previewId));
  try {
    await checkCancel();
    const emit = emitProgress(onProgress);
    const result = await ('projectId' in target
      ? commitInitial(store, state, target.projectId, checkCancel, emit)
      : commitRefresh(store, state, target.datasetId, acceptSchemaChanges, checkCancel, emit));
    // Same lifecycle as commitLegacy: success consumes the preview;
    // a throw anywhere above leaves it available for retry.
    consumeBridgePreview(previewId);
    return result;
  } finally {
    clearCancelScope(previewId);
  }
}
