// Regression coverage for the browser-test OPFS lifecycle: one store must
// not reserve dozens of sync-access-handle files, and the harness cleanup
// must remove the per-test pool state so later files do not inherit it.
import { afterEach, describe, expect, it } from 'vitest';
import { opfsSahPoolStats, spawn, terminateAndCleanSpawned } from './integration-helpers';

afterEach(terminateAndCleanSpawned);

describe('OPFS test-store cleanup', () => {
  it('one store uses the initial pool and cleanup removes its state', async () => {
    const db = `t-${crypto.randomUUID()}`;
    const api = spawn(db);
    await api.createProject('p');

    const open = await opfsSahPoolStats();
    expect(open).not.toBeNull();
    expect(open!.capacity).toBe(6);
    expect(open!.fileCount).toBe(1);

    await terminateAndCleanSpawned();
    expect(await opfsSahPoolStats()).toBeNull();
  });
});
