// Type-level contract between `DataApi` and the generated bindings
// (v0.3 plan Task 9): every payload that crosses the wasm boundary uses
// the ts-rs types verbatim — the assignments must hold in both
// directions or `tsc --noEmit` fails.

import type { DataApi, CommitResult, GridPage, ImportProgress, RunRecord } from './api';
import type { FreqOptions } from '@engine-types/FreqOptions';
import type { FreqResult } from '@engine-types/FreqResult';
import type { MeansOptions } from '@engine-types/MeansOptions';
import type { MeansResult } from '@engine-types/MeansResult';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { TablesOptions } from '@engine-types/TablesOptions';
import type { TablesResult } from '@engine-types/TablesResult';
import type { DatasetLink } from '@engine-types/DatasetLink';
import type { Receipt } from '@engine-types/Receipt';
import type { Inspection } from '@import-types/Inspection';
import type { ImportSettings } from '@import-types/ImportSettings';
import type { KeyCandidate } from '@import-types/KeyCandidate';
import type { DiffSummary } from '@import-types/DiffSummary';
import type { ValueType } from '@import-types/ValueType';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
    ? true
    : never
  : never;
type Assert<T extends true> = T;

type InspectionReturn = Awaited<ReturnType<DataApi['inspectFile']>>['inspection'];
type CandidatesReturn = Awaited<ReturnType<DataApi['inspectFile']>>['keyCandidates'];
type DiffReturn = Awaited<ReturnType<DataApi['diffAgainst']>>;
type SettingsParam = Parameters<DataApi['previewWithSettings']>[1];
type FreqOptionsParam = Parameters<DataApi['runFreq']>[3];
type TablesOptionsParam = Parameters<DataApi['runTables']>[3];
type MeansOptionsParam = Parameters<DataApi['runMeans']>[3];

// Binding types flow through the API unchanged, in both directions.
export type Check_a = Assert<Equal<InspectionReturn, Inspection>>;
export type Check_b = Assert<Equal<CandidatesReturn, KeyCandidate[]>>;
export type Check_c = Assert<Equal<DiffReturn, DiffSummary>>;
export type Check_d = Assert<Equal<SettingsParam, ImportSettings>>;
export type Check_e = Assert<Equal<FreqOptionsParam, FreqOptions>>;
export type Check_f = Assert<Equal<TablesOptionsParam, TablesOptions>>;
export type Check_o = Assert<Equal<MeansOptionsParam, MeansOptions>>;

// The API's own wire shapes match the plan (§5.3 surfaces, Task 9
// Interfaces block).
export type Check_g = Assert<Equal<ImportProgress['stage'], 'parse' | 'diff' | 'write' | 'snapshot'>>;
export type Check_h = Assert<Equal<CommitResult, { datasetId: string; version: number | null }>>;
export type Check_i = Assert<
  Equal<RunRecord['procedure'], 'freq' | 'tables' | 'means' | 'regress' | 'logistic'>
>;
export type Check_j = Assert<
  Equal<RunRecord['options'], FreqOptions | TablesOptions | MeansOptions | ModelSpec>
>;
export type Check_k = Assert<
  Equal<RunRecord['result'], FreqResult | TablesResult | MeansResult | LinearResult | LogisticResult>
>;
export type Check_l = Assert<Equal<RunRecord['receipt'], Receipt>>;
export type Check_p = Assert<Equal<RunRecord['command'], string>>;
export type Check_m = Assert<
  Equal<GridPage['columns'][number], { name: string; type: ValueType; missing: number }>
>;
export type Check_n = Assert<Equal<GridPage['rows'][number][number], string | null>>;

// v1.1 Task 13: the new RPCs carry JSON shapes the two wasm modules
// emit — no ts-rs bindings exist for them, so the checks pin the
// worker's declared shapes.
type InspectReturn = Awaited<ReturnType<DataApi['inspectLegacy']>>;
type RefreshReturn = Awaited<ReturnType<DataApi['planRefresh']>>;
type SessionReturn = Awaited<ReturnType<DataApi['openSession']>>;
type StateReturn = Awaited<ReturnType<DataApi['applyCommand']>>;
type WriteReturn = Awaited<ReturnType<DataApi['writeSession']>>;

export type Check_q = Assert<Equal<InspectReturn['previewId'], string>>;
export type Check_r = Assert<Equal<RefreshReturn['plan']['views'][number]['name'], string>>;
export type Check_s = Assert<Equal<SessionReturn['sourceVersion'], number>>;
export type Check_t = Assert<Equal<StateReturn['steps'], string[]>>;
export type Check_u = Assert<Equal<WriteReturn['datasetId'], string>>;

// v1.1 Task 13b: `replay`'s `links` argument is the serde
// `DatasetLink` shape — the store's camelCase `dataset_links` rows
// map onto it in `lang.ts` (`parentDataset`→`parent`, …).
export type Check_v = Assert<
  Equal<
    DatasetLink,
    {
      parent: string;
      child: string;
      child_key: string;
      parent_key: string;
      kind: 'relate' | 'grid';
    }
  >
>;

export const TYPES_CHECKED = true;
