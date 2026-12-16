// Main-thread client (v0.3 spec §5.2–5.3): `dataApi` is the typed
// `Remote<DataApi>` the UI uses. `wrapDataApi` does three things the
// raw Comlink proxy cannot: revives wired error objects into real
// `RpcError`s (Comlink drops custom properties off thrown Errors),
// `Comlink.proxy`s the `commitImport` progress callback, and hides the
// worker plumbing. Tests use `wrapDataApi` to drive workers with
// per-test database names.

import * as Comlink from 'comlink';
import type { Remote } from 'comlink';
import type { DataApi, ImportProgress } from './api';
import { isWiredRpcError, RpcError } from './errors';

/** Awaits `p`, reviving a wired RpcError into the real class. */
async function call<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (isWiredRpcError(e)) throw new RpcError(e.code, e.detail, e.message);
    throw e;
  }
}

export function wrapDataApi(worker: Worker): Remote<DataApi> {
  const r = Comlink.wrap<DataApi>(worker);
  const api: DataApi = {
    listProjects: () => call(r.listProjects()),
    createProject: (name) => call(r.createProject(name)),
    renameProject: (id, name) => call(r.renameProject(id, name)),
    deleteProject: (id) => call(r.deleteProject(id)),
    listDatasets: (projectId) => call(r.listDatasets(projectId)),
    getDataset: (id) => call(r.getDataset(id)),
    listVersions: (datasetId) => call(r.listVersions(datasetId)),
    getVersionPage: (datasetId, version, offset, limit) =>
      call(r.getVersionPage(datasetId, version, offset, limit)),
    inspectFile: (name, bytes) => call(r.inspectFile(name, bytes)),
    previewWithSettings: (sessionId, settings) =>
      call(r.previewWithSettings(sessionId, settings)),
    diffAgainst: (sessionId, datasetId, settings) =>
      call(r.diffAgainst(sessionId, datasetId, settings)),
    commitImport: (
      sessionId: string,
      target: { projectId: string; datasetName: string } | { datasetId: string },
      settings: Parameters<DataApi['commitImport']>[2],
      acceptSchemaChanges: boolean,
      onProgress: (p: ImportProgress) => void,
    ) => {
      // Spec §7.1: persistent storage is requested on first import.
      // The call is idempotent and the promise intentionally dropped.
      void navigator.storage?.persist?.();
      return call(
        r.commitImport(
          sessionId,
          target,
          settings,
          acceptSchemaChanges,
          Comlink.proxy(onProgress),
        ),
      );
    },
    cancelImport: (sessionId) => call(r.cancelImport(sessionId)),
    discardSession: (sessionId) => call(r.discardSession(sessionId)),
    inspectBridge: (input) => call(r.inspectBridge(input)),
    diffBridge: (previewId, datasetId) => call(r.diffBridge(previewId, datasetId)),
    commitBridge: (previewId, target, acceptSchemaChanges, onProgress) => {
      void navigator.storage?.persist?.();
      return call(
        r.commitBridge(previewId, target, acceptSchemaChanges, Comlink.proxy(onProgress)),
      );
    },
    discardBridgePreview: (previewId) => call(r.discardBridgePreview(previewId)),
    inspectLegacy: (files, codePage) => call(r.inspectLegacy(files, codePage)),
    inspectLegacySqlServer: (tables) => call(r.inspectLegacySqlServer(tables)),
    getLegacyProject: (projectId) => call(r.getLegacyProject(projectId)),
    getMigrationReport: (projectId) => call(r.getMigrationReport(projectId)),
    listLegacyImportVersions: (projectId) => call(r.listLegacyImportVersions(projectId)),
    getVersionColumns: (datasetId, version) => call(r.getVersionColumns(datasetId, version)),
    beginLegacyImport: (previewId) => call(r.beginLegacyImport(previewId)),
    commitLegacy: (previewId, onProgress) =>
      call(r.commitLegacy(previewId, Comlink.proxy(onProgress))),
    discardLegacyPreview: (previewId) => call(r.discardLegacyPreview(previewId)),
    planRefresh: (projectId, files, codePage) =>
      call(r.planRefresh(projectId, files, codePage)),
    commitRefresh: (previewId) => call(r.commitRefresh(previewId)),
    discardRefreshPreview: (previewId) => call(r.discardRefreshPreview(previewId)),
    inspectPlainLegacy: (files, codePage) => call(r.inspectPlainLegacy(files, codePage)),
    commitPlainLegacy: (previewId, tables, onProgress) =>
      call(r.commitPlainLegacy(previewId, tables, Comlink.proxy(onProgress))),
    discardPlainPreview: (previewId) => call(r.discardPlainPreview(previewId)),
    __holdNextImportCommit: () => call(r.__holdNextImportCommit()),
    __releaseImportCommitHold: () => call(r.__releaseImportCommitHold()),
    moveSessionsToCurrent: (projectId) => call(r.moveSessionsToCurrent(projectId)),
    openSession: (projectId, datasetId, version) =>
      call(r.openSession(projectId, datasetId, version)),
    openOrResumeSession: (projectId, datasetId, version) =>
      call(r.openOrResumeSession(projectId, datasetId, version)),
    checkProgram: (text, projectId) => call(r.checkProgram(text, projectId)),
    planProgram: (text, projectId) => call(r.planProgram(text, projectId)),
    getSessionPage: (sessionId, offset, limit) =>
      call(r.getSessionPage(sessionId, offset, limit)),
    listPrograms: (projectId) => call(r.listPrograms(projectId)),
    saveProgram: (projectId, name, text) => call(r.saveProgram(projectId, name, text)),
    listDatasetLinks: (projectId) => call(r.listDatasetLinks(projectId)),
    commandRegister: () => call(r.commandRegister()),
    parseExpression: (text) => call(r.parseExpression(text)),
    parseCommand: (text) => call(r.parseCommand(text)),
    printCommand: (command) => call(r.printCommand(command)),
    applyCommand: (sessionId, commandText) =>
      call(r.applyCommand(sessionId, commandText)),
    undoLast: (sessionId) => call(r.undoLast(sessionId)),
    runProgram: (sessionId, text, onEvent) =>
      call(r.runProgram(sessionId, text, Comlink.proxy(onEvent))),
    writeSession: (sessionId) => call(r.writeSession(sessionId)),
    runSessionProcedure: (sessionId, procedure, options) =>
      call(r.runSessionProcedure(sessionId, procedure, options)),
    runFreq: (projectId, datasetId, version, options) =>
      call(r.runFreq(projectId, datasetId, version, options)),
    runTables: (projectId, datasetId, version, options) =>
      call(r.runTables(projectId, datasetId, version, options)),
    runMeans: (projectId, datasetId, version, options) =>
      call(r.runMeans(projectId, datasetId, version, options)),
    listRuns: (projectId) => call(r.listRuns(projectId)),
    rerun: (runId, version) => call(r.rerun(runId, version)),
    explainRun: (runId, statistic) => call(r.explainRun(runId, statistic)),
    exportRun: (runId) => call(r.exportRun(runId)),
    deleteRun: (runId) => call(r.deleteRun(runId)),
    engineVersion: () => call(r.engineVersion()),
    storageEstimate: () => call(r.storageEstimate()),
    requestPersistence: () => call(r.requestPersistence()),
    __simulateQuotaOnNextWrite: () => call(r.__simulateQuotaOnNextWrite()),
    __clearSnapshotCache: () => call(r.__clearSnapshotCache()),
    __clearRunCommand: (runId) => call(r.__clearRunCommand(runId)),
  };
  return api as Remote<DataApi>;
}

/** The worker's `name` option: `<db>:<tab id>` — the db name feeds
 *  `openStore`, the tab id tags this tab's lock-channel messages
 *  (Task 13). Under Tauri the name is `epiora-tauri:<tab id>`: Tauri's
 *  IPC does not reach workers, so the name is how the store backend
 *  learns to pick the native relay (Task 14, store-backend.ts). */
export const inTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
export const workerName = `${inTauri ? 'epiora-tauri' : 'epiora'}:${crypto.randomUUID()}`;

let spawned: { worker: Worker; api: Remote<DataApi> } | null = null;

/** Spawns (once) this tab's data worker. Lazy since v1.0 Task 14: the
 *  `/calc` routes must not acquire the `epiora-store` Web Lock, so the
 *  worker — which takes the lock eagerly at startup — is created on
 *  first use, not at module load. Under Tauri the main-thread bridge
 *  attaches here so the listener precedes any relay message. */
export function dataWorker(): { worker: Worker; api: Remote<DataApi> } {
  if (spawned === null) {
    const worker = new Worker(new URL('./data.worker.ts', import.meta.url), {
      type: 'module',
      name: workerName,
    });
    if (inTauri) {
      void import('../tauri/bridge').then((m) => m.startTauriBridge(worker));
    }
    spawned = { worker, api: wrapDataApi(worker) };
  }
  return spawned;
}

/** The app's typed RPC client. A proxy: every method forwards to the
 *  worker created on first access, so importing this module (as every
 *  screen does, calc routes included) never spawns the store worker.
 *  Writes land on the proxy target and shadow the worker's method —
 *  e2e specs patch `window.dataApi.<method>` to drive failure paths. */
const dataApiTarget: Record<string | symbol, unknown> = {};
export const dataApi: Remote<DataApi> = new Proxy(dataApiTarget, {
  get: (target, prop: string | symbol) =>
    prop in target
      ? target[prop]
      : (dataWorker().api as unknown as Record<string | symbol, unknown>)[prop],
}) as unknown as Remote<DataApi>;
