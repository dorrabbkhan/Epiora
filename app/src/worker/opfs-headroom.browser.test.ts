// Regression coverage for sqlite-wasm sahpool write headroom. The seed
// worker seeds persistent databases in a fresh six-slot pool. For the
// write test the product store then opens a new sixth database, whose
// constructor would consume the last free slot without headroom growth;
// for the reopen test the sixth database already exists in the full pool.
// Journal-writing transactions must succeed without reserving dozens of
// sync-access-handle files.

import * as Comlink from 'comlink';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanOpfsSahPool,
  openHarness,
  openHarnessOnce,
  opfsSahPoolStats,
  terminateAndCleanSpawned,
} from './integration-helpers';
import type { OpfsPoolSeedApi } from './opfs-pool-seed.worker';

const HEADROOM = 4;
const CONSTRUCTOR_RETRY_GROWTH_STEP = 8;

async function seedPool(
  prefix: string,
  databases: number,
): Promise<{ capacity: number; fileCount: number }> {
  const worker = new Worker(new URL('./opfs-pool-seed.worker.ts', import.meta.url), {
    type: 'module',
  });
  try {
    const api = Comlink.wrap<OpfsPoolSeedApi>(worker);
    return await api.seedPool(prefix, databases);
  } finally {
    worker.terminate();
  }
}

async function prepareLastSlotOpen(): Promise<string> {
  const prefix = `headroom-${crypto.randomUUID()}`;
  const seeded = await seedPool(prefix, 5);
  expect(seeded).toEqual({ capacity: 6, fileCount: 5 });
  return `${prefix}-sixth`;
}

async function prepareExistingFullPool(): Promise<string> {
  const prefix = `headroom-${crypto.randomUUID()}`;
  const seeded = await seedPool(prefix, 6);
  expect(seeded).toEqual({ capacity: 6, fileCount: 6 });
  return `${prefix}-filler-5`;
}

async function expectBoundedPool(): Promise<void> {
  const stats = await opfsSahPoolStats();
  expect(stats).not.toBeNull();
  expect(stats!.capacity - stats!.fileCount).toBeGreaterThanOrEqual(HEADROOM);
  expect(stats!.capacity).toBeLessThanOrEqual(
    stats!.fileCount + HEADROOM + CONSTRUCTOR_RETRY_GROWTH_STEP,
  );
}

async function writeProbe(
  store: Awaited<ReturnType<typeof openHarnessOnce>>,
  value: number,
): Promise<void> {
  await store.transaction(async (tx) => {
    await tx.exec('CREATE TABLE IF NOT EXISTS headroom_probe(x)');
    await tx.exec('INSERT INTO headroom_probe VALUES (?)', [value]);
  });
  expect(await store.query('SELECT x FROM headroom_probe WHERE x = ?', [value])).toEqual([
    { x: value },
  ]);
}

beforeEach(cleanOpfsSahPool);
afterEach(terminateAndCleanSpawned);

describe('OPFS sahpool write headroom', () => {
  it('full_pool_write_after_open_succeeds', async () => {
    const db = await prepareLastSlotOpen();
    const store = await openHarnessOnce(db);

    await writeProbe(store, 1);
    await expectBoundedPool();
    await store.close();
  });

  it('full_pool_reopen_succeeds', async () => {
    const db = await prepareExistingFullPool();
    const first = await openHarnessOnce(db);
    await first.close();

    const reopened = await openHarness(db);
    await writeProbe(reopened, 2);
    await expectBoundedPool();
    await reopened.close();
  });
});
