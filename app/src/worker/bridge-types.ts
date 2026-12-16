// Shared collection-bridge worker types (v1.2 Task 17a, spec §6).
// These mirror the serde JSON epiora-bridge-wasm emits; the crate has
// no ts-rs surface because `Dataset` intentionally is not serde.

import type { ValueType } from '@import-types/ValueType';

export type BridgePlatform = 'kobo' | 'odk' | 'redcap';

export interface BridgeFileInput {
  platform: BridgePlatform;
  /** XLSForm bytes for Kobo/ODK, REDCap dictionary CSV for REDCap. */
  formName: string;
  formBytes: Uint8Array;
  exportName: string;
  exportBytes: Uint8Array;
}

export interface RecordKeySpec {
  record: string;
  event: string | null;
  instance: string | null;
}

export interface BridgeLink {
  parent: string;
  child: string;
  parent_key: string[];
  child_key: string[];
  kind: 'repeat_group' | 'repeating_instrument' | 'repeating_event';
}

export interface BridgeDatasetSummary {
  name: string;
  rowCount: number;
  contentHash: string;
}

export interface BridgeInspection {
  previewId: string;
  platform: BridgePlatform;
  formName: string;
  exportName: string;
  rootDataset: string;
  datasets: BridgeDatasetSummary[];
  links: BridgeLink[];
  key: RecordKeySpec;
  report: Record<string, unknown>;
}

export interface BridgeMappedDataset extends BridgeDatasetSummary {
  snapshot: Uint8Array;
  schema: [string, ValueType][];
}

export interface MappedBridge {
  datasets: BridgeMappedDataset[];
  links: BridgeLink[];
  key: RecordKeySpec;
  report: Record<string, unknown>;
}

export interface TypeChange {
  column: string;
  from: ValueType;
  to: ValueType;
}

export interface SchemaChanges {
  added_columns: string[];
  removed_columns: string[];
  type_changes: TypeChange[];
}

export interface BridgeDatasetDiff {
  name: string;
  datasetId: string | null;
  status: 'unchanged' | 'changed' | 'new' | 'missing';
  added: number;
  removed: number;
  changed: number;
  schema: SchemaChanges;
  unchanged: boolean;
  samples: Record<string, unknown[]>;
}

export interface BridgeDiff {
  unchanged: boolean;
  datasets: BridgeDatasetDiff[];
}

export type BridgeCommitTarget = { projectId: string } | { datasetId: string };

export interface BridgeVersionWrite {
  datasetId: string;
  name: string;
  version: number;
  status: 'created' | 'changed';
}

export interface BridgeCommitResult {
  projectId: string;
  rootDatasetId: string;
  unchanged: boolean;
  versions: BridgeVersionWrite[];
}
