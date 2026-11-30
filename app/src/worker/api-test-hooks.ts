// Test-only RPC hooks (kept out of api.ts so the production surface
// stays under the file-size rule). Every method is inert unless the
// build sets VITE_TEST_HOOKS=1.
import { rpc } from './errors';
import { wire } from './rpc-wire';
import * as importer from './importer';
import { clearSnapshotCache } from './snapshots';
import { withStore } from './store-backend';

function disabled() {
  return Promise.reject(rpc('not_found', 'test hooks are disabled in this build'));
}

export const testHooks = {
  __holdNextImportCommit: wire(() => {
    if (import.meta.env.VITE_TEST_HOOKS !== '1') return disabled();
    return importer.holdNextImportCommit();
  }),
  __releaseImportCommitHold: wire(() => {
    if (import.meta.env.VITE_TEST_HOOKS !== '1') return disabled();
    return importer.releaseImportCommitHold();
  }),
  __simulateQuotaOnNextWrite: wire(() => {
    if (import.meta.env.VITE_TEST_HOOKS !== '1') return disabled();
    return withStore(async (s) => {
      s.__simulateQuotaOnNextWrite?.();
    });
  }),
  __clearSnapshotCache: wire(() => {
    if (import.meta.env.VITE_TEST_HOOKS !== '1') return disabled();
    clearSnapshotCache();
    return Promise.resolve();
  }),
  __clearRunCommand: wire((runId: string) => {
    if (import.meta.env.VITE_TEST_HOOKS !== '1') return disabled();
    return withStore(async (s) => {
      await s.exec('UPDATE runs SET command = NULL WHERE id = ?', [runId]);
    });
  }),
};
