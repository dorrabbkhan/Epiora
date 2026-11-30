// READ execution for language sessions (v1.1 spec §5.3): resolve a
// project dataset/view by name, make its current version the session's
// replay source and restart the recipe. GLOBAL and PERMANENT DEFINE
// steps survive the source change; STANDARD definitions and every
// dataset-specific cleaning step are discarded as in Epi Info.

import { rpc } from './errors';
import { loadEntry } from './snapshots';
import { replaySession, type SessionMem } from './lang';
import * as datasets from '../store/repo/datasets';
import * as versions from '../store/repo/versions';
import type { Store } from '../store/types';

function carriedAcrossRead(steps: string[]): string[] {
  return steps.filter((step) =>
    /^DEFINE\s+\S+[\s\S]*\s(?:GLOBAL|PERMANENT)$/.test(step),
  );
}

/** Switch `s`'s working source to the project dataset named `name`
 *  (case-insensitive, as Epi Info table names are). A failed resolution
 *  or replay leaves the prior source and recipe untouched. */
export async function readSession(
  store: Store,
  s: SessionMem,
  name: string,
): Promise<void> {
  const target = (await datasets.listByProject(store, s.projectId)).find(
    (d) => d.name.toLowerCase() === name.toLowerCase(),
  );
  if (target === undefined) {
    throw rpc('not_found', `dataset ${name} does not exist in project ${s.projectId}`);
  }
  const version = target.currentVersion;
  const vrow = await versions.get(store, target.id, version);
  if (vrow === null) {
    throw rpc('snapshot_unavailable', `dataset ${target.id} has no version ${version}`);
  }

  const prior = {
    datasetId: s.datasetId,
    datasetName: s.datasetName,
    sourceVersion: s.sourceVersion,
    sourceSha256: s.sourceSha256,
    source: s.source,
    steps: s.steps,
    view: s.view,
    viewSha256: s.viewSha256,
    recipeSha256: s.recipeSha256,
    settings: s.settings,
  };
  try {
    const entry = await loadEntry(store, target.id, version);
    s.datasetId = target.id;
    s.datasetName = target.name;
    s.sourceVersion = version;
    s.sourceSha256 = vrow.contentHash;
    s.source = entry.bytes;
    s.steps = carriedAcrossRead(s.steps);
    s.view = null;
    await replaySession(store, s);
  } catch (e) {
    s.datasetId = prior.datasetId;
    s.datasetName = prior.datasetName;
    s.sourceVersion = prior.sourceVersion;
    s.sourceSha256 = prior.sourceSha256;
    s.source = prior.source;
    s.steps = prior.steps;
    s.view = prior.view;
    s.viewSha256 = prior.viewSha256;
    s.recipeSha256 = prior.recipeSha256;
    s.settings = prior.settings;
    throw e;
  }
}
