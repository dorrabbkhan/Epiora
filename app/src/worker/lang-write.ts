// WRITE's store step for language sessions (v1.1 spec §5.1): the
// materialized working view becomes a new dataset version through the
// canonical records/changes/imports path. Kept separate from the program
// runner so both modules stay single-purpose and under the size rule.

import { importer } from './engines';
import { rpc } from './errors';
import { gridPage } from './snapshot-codec';
import { writeLegacyVersion } from './legacy-records';
import {
  getSessionMem,
  recipeTextOf,
  replaySession,
  type DatasetVersion,
  type SessionMem,
} from './lang';
import * as datasets from '../store/repo/datasets';
import * as records from '../store/repo/records';
import type { Store } from '../store/types';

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

/** The materialized working view becomes a new version of the session's
 *  dataset. The rewrite clears the prior current-record rows inside the
 *  same transaction; every materialized row is then written as this
 *  version's canonical state. The version's `imports.settings` row is
 *  the provenance record — source stamp, canonical recipe text and both
 *  hashes. */
export async function writeSessionTo(store: Store, s: SessionMem): Promise<DatasetVersion> {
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

/** `writeSession(sessionId)` — the RPC surface for `writeSessionTo`. */
export async function writeSession(store: Store, sessionId: string): Promise<DatasetVersion> {
  return writeSessionTo(store, getSessionMem(sessionId));
}
