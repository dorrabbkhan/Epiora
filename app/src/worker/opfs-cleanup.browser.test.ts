// Regression coverage for the browser-test OPFS lifecycle: one store must
// not reserve dozens of sync-access-handle files, and the harness cleanup
// must remove the per-test pool state so later files do not inherit it.
import { afterEach, describe, expect, it } from 'vitest';
import { spawn, terminateAndCleanSpawned } from './integration-helpers';

interface PoolStats {
  capacity: number;
  associated: number;
  bytes: number;
}

async function poolStats(): Promise<PoolStats | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const pool = await root.getDirectoryHandle('.opfs-sahpool');
    const opaque = await pool.getDirectoryHandle('.opaque');
    const stats = { capacity: 0, associated: 0, bytes: 0 };
    for await (const entry of opaque.values()) {
      if (entry.kind !== 'file') continue;
      const file = await entry.getFile();
      stats.capacity += 1;
      stats.bytes += file.size;
      const header = new Uint8Array(await file.slice(0, 512).arrayBuffer());
      if (header[0] !== 0) stats.associated += 1;
    }
    return stats;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return null;
    throw e;
  }
}

afterEach(terminateAndCleanSpawned);

describe('OPFS test-store cleanup', () => {
  it('one store uses the initial pool and cleanup removes its state', async () => {
    const db = `t-${crypto.randomUUID()}`;
    const api = spawn(db);
    await api.createProject('p');

    const open = await poolStats();
    expect(open).not.toBeNull();
    expect(open!.capacity).toBe(6);
    expect(open!.associated).toBe(1);

    await terminateAndCleanSpawned();
    expect(await poolStats()).toBeNull();
  });
});
