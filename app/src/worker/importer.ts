// Import sessions, inspect/preview and diff (v0.3 spec §4.2, §5.3,
// §6.4). `inspectFile` keeps the file bytes and a cached
// `ImportedHandle` keyed by the exact settings JSON until
// `discardSession` or the commit in commit.ts; the handle is what
// `recordBatch`, `toSnapshot`, `contentHash` and `diffAgainst` page
// over.
//
// `getSession`, `importedFor` and `destroySession` are exported for
// commit.ts — the single-transaction commit lives there.

import type { ImportedHandle } from '@import/epiora_import_wasm';
import type { DiffSummary } from '@import-types/DiffSummary';
import type { ImportSettings } from '@import-types/ImportSettings';
import type { Inspection } from '@import-types/Inspection';
import type { KeyCandidate } from '@import-types/KeyCandidate';
import { bridge, importer } from './engines';
import { rpc, RpcError } from './errors';
import { loadEntry } from './snapshots';
import * as datasets from '../store/repo/datasets';
import type { Store } from '../store/types';
import type {
  BridgeFileInput,
  BridgeInspection,
  MappedBridge,
} from './bridge-types';

export interface Session {
  name: string;
  bytes: Uint8Array;
  imported: { settingsKey: string; handle: ImportedHandle } | null;
  cancelled: boolean;
}

const sessions = new Map<string, Session>();

// Cancellation scopes outside the CSV import session map (v1.1 Task
// 15): a legacy preview id registers here so the same `cancelImport`
// RPC can stop its commit between dataset writes.
const cancelScopes = new Set<string>();
const cancelledScopes = new Set<string>();

export function registerCancelScope(id: string): void {
  cancelScopes.add(id);
  cancelledScopes.delete(id);
}

export function clearCancelScope(id: string): void {
  cancelScopes.delete(id);
  cancelledScopes.delete(id);
}

export function cancelScopeRequested(id: string): boolean {
  return cancelledScopes.has(id);
}

interface ImportCommitHold {
  entered: Promise<void>;
  enteredResolve: () => void;
  release: Promise<void>;
  releaseResolve: () => void;
}

let importCommitHold: ImportCommitHold | null = null;

function testHooksDisabled(): Promise<never> {
  return Promise.reject(rpc('not_found', 'test hooks are disabled in this build'));
}

/** Test hook (`VITE_TEST_HOOKS=1` only): arms a one-shot gate at the
 *  import commit boundary. The returned promise resolves when a commit
 *  reaches that gate; `releaseImportCommitHold` releases the worker. */
export function holdNextImportCommit(): Promise<void> {
  if (import.meta.env.VITE_TEST_HOOKS !== '1') return testHooksDisabled();
  if (importCommitHold !== null) return importCommitHold.entered;
  let enteredResolve!: () => void;
  let releaseResolve!: () => void;
  const entered = new Promise<void>((resolve) => {
    enteredResolve = resolve;
  });
  const release = new Promise<void>((resolve) => {
    releaseResolve = resolve;
  });
  importCommitHold = { entered, enteredResolve, release, releaseResolve };
  return entered;
}

/** Releases the one-shot import commit gate. Without an armed gate this
 *  is a no-op so a failing test's teardown cannot create a new error. */
export function releaseImportCommitHold(): Promise<void> {
  if (import.meta.env.VITE_TEST_HOOKS !== '1') return testHooksDisabled();
  importCommitHold?.releaseResolve();
  return Promise.resolve();
}

/** Awaits an armed test-only import commit gate. Production builds never
 *  consult the gate state: without `VITE_TEST_HOOKS=1` this returns in
 *  the same microtask and the commit path has no test-only wait. */
export async function awaitImportCommitHold(): Promise<void> {
  if (import.meta.env.VITE_TEST_HOOKS !== '1') return;
  const hold = importCommitHold;
  if (hold === null) return;
  hold.enteredResolve();
  await hold.release;
  if (importCommitHold === hold) importCommitHold = null;
}

/** Yields once so the cancel RPC can run, then reads the live flag and
 *  throws the stable `cancelled` code when it is set (shared by CSV and
 *  legacy commits). The callback shape is deliberate: passing a boolean
 *  captures it before the yield and makes a cancel landing inside that
 *  yield invisible. */
export async function throwWhenCancelled(cancelled: () => boolean): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  if (cancelled()) throw rpc('cancelled', 'the import was cancelled');
}

export function getSession(sessionId: string): Session {
  const s = sessions.get(sessionId);
  if (s === undefined) {
    throw rpc('session_not_found', `import session ${sessionId} does not exist`);
  }
  return s;
}

export function destroySession(sessionId: string): void {
  sessions.get(sessionId)?.imported?.handle.free();
  sessions.delete(sessionId);
}

/** The ImportedHandle for `settings`, reusing the session's cached one
 *  when the settings are byte-identical. */
export async function importedFor(
  s: Session,
  settings: ImportSettings,
): Promise<ImportedHandle> {
  const settingsKey = JSON.stringify(settings);
  if (s.imported?.settingsKey === settingsKey) return s.imported.handle;
  const imp = await importer();
  const handle = imp.importFile(s.bytes, s.name, settings);
  s.imported?.handle.free();
  s.imported = { settingsKey, handle };
  return handle;
}

export async function inspectFile(
  name: string,
  bytes: ArrayBuffer,
): Promise<{ sessionId: string; inspection: Inspection; keyCandidates: KeyCandidate[] }> {
  const imp = await importer();
  const data = new Uint8Array(bytes);
  const inspection = imp.inspect(data, name) as Inspection;
  const handle = imp.importFile(data, name, inspection.settings);
  const sessionId = crypto.randomUUID();
  sessions.set(sessionId, {
    name,
    bytes: data,
    imported: { settingsKey: JSON.stringify(inspection.settings), handle },
    cancelled: false,
  });
  return { sessionId, inspection, keyCandidates: handle.keyCandidates() as KeyCandidate[] };
}

export async function previewWithSettings(
  sessionId: string,
  settings: ImportSettings,
): Promise<{ inspection: Inspection; keyCandidates: KeyCandidate[] }> {
  const s = getSession(sessionId);
  const imp = await importer();
  const inspection = imp.inspectWith(s.bytes, s.name, settings) as Inspection;
  const handle = await importedFor(s, inspection.settings);
  return { inspection, keyCandidates: handle.keyCandidates() as KeyCandidate[] };
}

export async function diffAgainst(
  store: Store,
  sessionId: string,
  datasetId: string,
  settings: ImportSettings,
): Promise<DiffSummary> {
  const s = getSession(sessionId);
  const dataset = await datasets.get(store, datasetId);
  if (dataset === null) throw rpc('not_found', `dataset ${datasetId} does not exist`);
  const handle = await importedFor(s, settings);
  const prev = await loadEntry(store, datasetId, dataset.currentVersion);
  const imp = await importer();
  const diff = imp.diffAgainst(prev.bytes, handle);
  const summary = diff.summary() as DiffSummary;
  diff.free();
  return summary;
}


// ---- v1.2 Task 17a: collection-bridge preview sessions ----

export interface BridgePreviewState {
  input: BridgeFileInput;
  mapped: MappedBridge;
  formSha256: string;
  exportSha256: string;
}

const bridgePreviews = new Map<string, BridgePreviewState>();

function invalidBridgeSettings(message: string): RpcError {
  return new RpcError('ImportError', 'invalid_settings', message);
}

function bridgeExportKind(input: BridgeFileInput): string {
  const match = /\.([^.]+)$/.exec(input.exportName.toLowerCase());
  const extension = match?.[1] ?? '';
  if (input.platform === 'redcap') {
    if (extension !== 'csv') {
      throw invalidBridgeSettings('a REDCap bridge export must be a raw CSV file');
    }
    return 'redcap_raw_csv';
  }
  if (!['xlsx', 'csv', 'zip'].includes(extension)) {
    throw invalidBridgeSettings('a Kobo/ODK bridge export must be XLSX, CSV or ZIP');
  }
  return `${input.platform}_${extension}`;
}

interface BridgeChoice {
  code: string;
  label: string;
}

interface BridgeFormField {
  name: string;
  kind: unknown;
  choices?: BridgeChoice[];
}

interface BridgeFormSpec {
  datasets: Array<{ name: string; fields: BridgeFormField[] }>;
}

/** Adds the owner-approved report-only choice-label table. Snapshot
 *  label sets still carry select_one labels; select_multiple labels are
 *  deliberately report-only so the Task 16 golden hashes are unchanged. */
function reportWithValueLabels(
  form: BridgeFormSpec,
  report: Record<string, unknown>,
): Record<string, unknown> {
  const valueLabels: Record<string, Record<string, Record<string, string>>> = {};
  for (const dataset of form.datasets) {
    const fields: Record<string, Record<string, string>> = {};
    for (const field of dataset.fields) {
      if (
        (field.kind === 'select_one' || field.kind === 'select_multiple_original') &&
        Array.isArray(field.choices) &&
        field.choices.length > 0
      ) {
        fields[field.name] = Object.fromEntries(
          field.choices.map((choice) => [choice.code, choice.label]),
        );
      }
    }
    if (Object.keys(fields).length > 0) valueLabels[dataset.name] = fields;
  }
  return { ...report, value_labels: valueLabels };
}

function mapBridgeInput(
  wasm: Awaited<ReturnType<typeof bridge>>,
  input: BridgeFileInput,
): MappedBridge {
  const form = (
    input.platform === 'redcap'
      ? wasm.parseRedcapDictionary(input.formBytes)
      : wasm.parseXlsform(input.formBytes)
  ) as BridgeFormSpec;
  const raw = wasm.mapRecords(form, {
    kind: bridgeExportKind(input),
    name: input.exportName,
    // serde-wasm-bindgen represents Vec<u8> inside a JSON enum as a
    // sequence; passing the Uint8Array itself is a byte-array type error.
    bytes: Array.from(input.exportBytes),
  }) as {
    datasets: Array<{
      name: string;
      rows: number;
      schema: MappedBridge['datasets'][number]['schema'];
      content_hash: string;
      snapshot: number[];
    }>;
    links: MappedBridge['links'];
    key: MappedBridge['key'];
    report: Record<string, unknown>;
  };
  return {
    datasets: raw.datasets.map((dataset) => ({
      name: dataset.name,
      rowCount: dataset.rows,
      contentHash: dataset.content_hash,
      schema: dataset.schema,
      snapshot: new Uint8Array(dataset.snapshot),
    })),
    links: raw.links,
    key: raw.key,
    report: reportWithValueLabels(form, raw.report),
  };
}

/** Maps already-read form/export bytes into an ephemeral bridge import
 *  preview. No bytes leave the worker and nothing is committed here. */
export async function inspectBridge(input: BridgeFileInput): Promise<BridgeInspection> {
  const wasm = await bridge();
  const imp = await importer();
  const mapped = mapBridgeInput(wasm, input);
  const root = mapped.datasets[0];
  if (root === undefined) {
    throw invalidBridgeSettings('the bridge export produced no datasets');
  }
  const previewId = crypto.randomUUID();
  const state: BridgePreviewState = {
    input,
    mapped,
    formSha256: imp.sha256(input.formBytes),
    exportSha256: imp.sha256(input.exportBytes),
  };
  bridgePreviews.set(previewId, state);
  return {
    previewId,
    platform: input.platform,
    formName: input.formName,
    exportName: input.exportName,
    rootDataset: root.name,
    datasets: mapped.datasets.map(({ name, rowCount, contentHash }) => ({
      name,
      rowCount,
      contentHash,
    })),
    links: mapped.links,
    key: mapped.key,
    report: mapped.report,
  };
}

export function getBridgePreview(previewId: string): BridgePreviewState {
  const state = bridgePreviews.get(previewId);
  if (state === undefined) {
    throw rpc('session_not_found', `bridge preview ${previewId} does not exist`);
  }
  return state;
}

/** A successful bridge commit owns the preview's bytes/snapshots now;
 *  consuming it prevents a duplicate commit and releases worker memory.
 *  Failed commits deliberately do not call this so the caller can retry. */
export function consumeBridgePreview(previewId: string): void {
  bridgePreviews.delete(previewId);
}

export async function discardBridgePreview(previewId: string): Promise<void> {
  getBridgePreview(previewId);
  bridgePreviews.delete(previewId);
}

export async function cancelImport(sessionId: string): Promise<void> {
  const s = sessions.get(sessionId);
  if (s !== undefined) {
    s.cancelled = true;
    return;
  }
  if (cancelScopes.has(sessionId)) {
    cancelledScopes.add(sessionId);
    return;
  }
  throw rpc('session_not_found', `import session ${sessionId} does not exist`);
}

export async function discardSession(sessionId: string): Promise<void> {
  const s = getSession(sessionId);
  s.cancelled = true;
  destroySession(sessionId);
}
