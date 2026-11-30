// Shared worker API surface types. Split from api.ts so the RPC
// implementation surface stays within the file-size rule (v1.1 Task 17).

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
