// The collection-bridge slice of the typed worker RPC surface (v1.2
// Task 17a). Kept beside api.ts so the facade itself stays small; the
// methods are spread into the exported `api` object unchanged.

import * as bridgeCommit from './bridge-commit';
import * as importer from './importer';
import { wire } from './rpc-wire';
import { withStore } from './store-backend';
import type { ImportProgress } from './api-types';
import type {
  BridgeCommitResult,
  BridgeCommitTarget,
  BridgeDiff,
  BridgeFileInput,
  BridgeInspection,
} from './bridge-types';

export type {
  BridgeCommitResult,
  BridgeCommitTarget,
  BridgeDatasetDiff,
  BridgeDiff,
  BridgeFileInput,
  BridgeInspection,
  BridgeLink,
  BridgePlatform,
  BridgeVersionWrite,
  RecordKeySpec,
} from './bridge-types';

export interface BridgeDataApi {
  /** Maps a Kobo/ODK XLSForm+export or REDCap dictionary+raw export. */
  inspectBridge(input: BridgeFileInput): Promise<BridgeInspection>;
  /** Diffs a fresh bridge preview against the committed import group. */
  diffBridge(previewId: string, datasetId: string): Promise<BridgeDiff>;
  /** Commits a bridge import or re-pull in one transaction. */
  commitBridge(
    previewId: string,
    target: BridgeCommitTarget,
    acceptSchemaChanges: boolean,
    onProgress: (p: ImportProgress) => void,
  ): Promise<BridgeCommitResult>;
  /** Abandons an uncommitted bridge preview. */
  discardBridgePreview(previewId: string): Promise<void>;
}

export const bridgeApi: BridgeDataApi = {
  inspectBridge: wire((input) => importer.inspectBridge(input)),
  diffBridge: wire((previewId, datasetId) =>
    withStore((s) => bridgeCommit.diffBridge(s, previewId, datasetId)),
  ),
  commitBridge: wire((previewId, target, acceptSchemaChanges, onProgress) =>
    withStore((s) =>
      bridgeCommit.commitBridge(s, previewId, target, acceptSchemaChanges, onProgress),
    ),
  ),
  discardBridgePreview: wire((previewId) => importer.discardBridgePreview(previewId)),
};
