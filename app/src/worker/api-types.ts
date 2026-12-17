// Shared worker API surface types. Split from api.ts so the RPC
// implementation surface stays within the file-size rule (v1.1 Task 17).

import type { Note } from '@engine-types/Note';
import type { Receipt } from '@engine-types/Receipt';
import type { FreqOptions } from '@engine-types/FreqOptions';
import type { FreqResult } from '@engine-types/FreqResult';
import type { MeansOptions } from '@engine-types/MeansOptions';
import type { MeansResult } from '@engine-types/MeansResult';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { TablesOptions } from '@engine-types/TablesOptions';
import type { TablesResult } from '@engine-types/TablesResult';

export interface ImportProgress {
  stage: 'parse' | 'diff' | 'write' | 'snapshot';
  done: number;
  total: number;
}

export interface StorageEstimate {
  usage: number;
  quota: number;
  persisted: boolean;
}

export interface RegisterEntry {
  name: string;
  grammar?: string;
  status: 'supported' | 'planned' | 'not_planned';
  affects_data?: boolean;
  version: string | null;
  options?: string[];
  reason?: string;
}

export interface CommandRegister {
  source: unknown;
  commands: RegisterEntry[];
  functions: RegisterEntry[];
  field_types: { name: string; epiora_type?: string; status: string; version: string | null }[];
  modules: { module: string; feature: string; version: string | null }[];
}

export interface RunRecord {
  id: string;
  projectId: string;
  datasetId: string;
  version: number;
  procedure: 'freq' | 'tables' | 'means' | 'regress' | 'logistic';
  options: FreqOptions | TablesOptions | MeansOptions | ModelSpec;
  result: FreqResult | TablesResult | MeansResult | LinearResult | LogisticResult;
  receipt: Receipt;
  receiptSha256: string;
  /** The equivalent Epi Info command (v1.0 Task 15, spec §7.3):
   *  stored for new runs; generated on load by `epiInfoCommand` for
   *  rows written before store schema v2 — never written back. */
  command: string;
  /** The run's assumption notes (v1.0 Task 23, spec §6.1): stored at
   *  insert for new runs; `[]` on rows written before store schema
   *  v3 — the notes side channel did not exist when they ran. */
  notes: Note[];
  createdAt: string;
  newerVersion: number | null;
}
