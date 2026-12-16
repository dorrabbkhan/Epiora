// Test-only support worker for the OPFS sahpool headroom regression:
// seeds persistent database slots without going through openOpfsStore,
// whose bounded-headroom policy is the behaviour under test. The worker
// pauses before returning so its sync access handles do not leak into
// the harness worker opened by the test.

import * as Comlink from 'comlink';
import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import sqlite3WasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';

const init = sqlite3InitModule as unknown as (cfg?: {
  locateFile?: (file: string) => string;
}) => Promise<Sqlite3Static>;

const api = {
  async seedPool(
    prefix: string,
    databases: number,
  ): Promise<{ capacity: number; fileCount: number }> {
    const sqlite3 = await init({ locateFile: () => sqlite3WasmUrl });
    const pool = await sqlite3.installOpfsSAHPoolVfs({});
    try {
      for (let i = 0; i < databases; i++) {
        const db = new pool.OpfsSAHPoolDb(`${prefix}-filler-${i}`);
        db.close();
      }
      return { capacity: pool.getCapacity(), fileCount: pool.getFileCount() };
    } finally {
      pool.pauseVfs();
    }
  },
};

export type OpfsPoolSeedApi = typeof api;

Comlink.expose(api);
