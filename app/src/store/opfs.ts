// OPFS backend for the browser (v0.3 plan Task 8): sqlite-wasm's
// opfs-sahpool VFS. Worker-only — createSyncAccessHandle does not exist
// on the main thread — so UI code reaches this through the data worker.

import sqlite3InitModule, {
  type OpfsSAHPoolDatabase,
  type SAHPoolUtil,
  type Sqlite3Static,
} from '@sqlite.org/sqlite-wasm';
import sqlite3WasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import initSql from '../../../store/migrations/0001_init.sql?raw';
import runCommandSql from '../../../store/migrations/0002_run_command.sql?raw';
import runNotesSql from '../../../store/migrations/0003_run_notes.sql?raw';
import legacySql from '../../../store/migrations/0004_legacy.sql?raw';
import sessionsSql from '../../../store/migrations/0005_sessions.sql?raw';
import { mapError } from './map-error';
import { migrate } from './migrate';
import { StoreError, type Row, type SqlValue, type Store, type Tx } from './types';

const MIGRATIONS: { version: number; sql: string }[] = [
  { version: 1, sql: initSql },
  { version: 2, sql: runCommandSql },
  { version: 3, sql: runNotesSql },
  { version: 4, sql: legacySql },
  { version: 5, sql: sessionsSql },
];

const WRITE_RE =
  /^\s*(?:insert|update|delete|replace|create|drop|alter|vacuum|reindex|attach|detach|truncate)\b/i;
// Slots for journal/temp files of open databases.
const SAHPOOL_HEADROOM = 4;
const SAHPOOL_CONSTRUCTOR_RETRY_GROWTH = 8;

let sqlite3P: Promise<Sqlite3Static> | null = null;
let poolP: Promise<SAHPoolUtil> | null = null;

function getSqlite(): Promise<Sqlite3Static> {
  // The bundled .d.ts declares init() with no parameters, but the
  // implementation accepts an optional config object; locateFile must
  // point at the ?url-rewritten wasm asset under Vite.
  const init = sqlite3InitModule as unknown as (cfg?: {
    locateFile?: (file: string) => string;
  }) => Promise<Sqlite3Static>;
  sqlite3P ??= init({ locateFile: () => sqlite3WasmUrl });
  return sqlite3P;
}

function getPool(): Promise<SAHPoolUtil> {
  poolP ??= getSqlite()
    .then((sqlite3) =>
      sqlite3.installOpfsSAHPoolVfs(
        // The bundled .d.mts omits this option, but without it a retry
        // re-throws the internally cached init failure.
        { forceReinitIfPreviouslyFailed: true } as Parameters<
          Sqlite3Static['installOpfsSAHPoolVfs']
        >[0],
      ),
    )
    .catch((e: unknown) => {
      poolP = null;
      throw e;
    });
  return poolP;
}

async function ensureSahpoolHeadroom(pool: SAHPoolUtil): Promise<void> {
  const free = Number(pool.getCapacity()) - Number(pool.getFileCount());
  const shortfall = SAHPOOL_HEADROOM - free;
  if (shortfall > 0) await pool.addCapacity(shortfall);
}

/**
 * Releases the pool's sync access handles without destroying data.
 * `Store.close` only closes the database: the installed VFS keeps a
 * handle open on every pool file until it is paused, so while this
 * worker lives no other tab's worker can open the pool (the take-over
 * bug fixed 2026-11-22). Called by `closeStore` on lock loss; a later
 * `openOpfsStore` un-pauses the VFS.
 */
export async function releaseOpfsPool(): Promise<void> {
  const pool = await poolP?.catch(() => null);
  if (pool !== null && pool !== undefined && !pool.isPaused()) {
    pool.pauseVfs();
  }
}

function makeStore(sqlite3: Sqlite3Static, db: OpfsSAHPoolDatabase): Store {
  let closed = false;
  let failNextWrite = false;

  const guard = () => {
    if (closed) throw new StoreError('sql', 'store is closed');
  };

  const execRaw = (sql: string, params?: SqlValue[]): void => {
    db.exec(params === undefined ? { sql } : { sql, bind: params });
  };

  const tx: Tx = {
    exec: (sql, params) => {
      try {
        guard();
        if (failNextWrite && WRITE_RE.test(sql)) {
          failNextWrite = false;
          throw new StoreError('quota_exceeded', 'simulated quota exhaustion on write');
        }
        execRaw(sql, params);
        return Promise.resolve();
      } catch (e) {
        return Promise.reject(mapError(sqlite3, e, 'run'));
      }
    },
    query: (sql, params) => {
      try {
        guard();
        const rows = db.exec({
          sql,
          ...(params === undefined ? {} : { bind: params }),
          rowMode: 'object',
          returnValue: 'resultRows',
        }) as Record<string, SqlValue>[];
        return Promise.resolve(rows as Row[]);
      } catch (e) {
        return Promise.reject(mapError(sqlite3, e, 'run'));
      }
    },
  };

  return {
    exec: tx.exec,
    query: tx.query,
    transaction: async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => {
      guard();
      try {
        execRaw('BEGIN');
      } catch (e) {
        throw mapError(sqlite3, e, 'run');
      }
      let result: T;
      try {
        result = await fn(tx);
      } catch (e) {
        try {
          execRaw('ROLLBACK');
        } catch {
          // The connection may already have dropped the transaction.
        }
        throw e;
      }
      try {
        execRaw('COMMIT');
      } catch (e) {
        try {
          execRaw('ROLLBACK');
        } catch {
          // The connection may already have dropped the transaction.
        }
        throw mapError(sqlite3, e, 'run');
      }
      return result;
    },
    close: () => {
      if (!closed) {
        closed = true;
        db.close();
      }
      return Promise.resolve();
    },
    __simulateQuotaOnNextWrite: () => {
      failNextWrite = true;
    },
  };
}

/**
 * Opens (creating if needed) the OPFS database `name`, turns on
 * foreign keys and applies pending migrations in one transaction.
 */
export async function openOpfsStore(name: string): Promise<Store> {
  const sqlite3 = await getSqlite().catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    throw new StoreError('sql', `sqlite-wasm init failed: ${message}`, { cause: e });
  });
  let db: OpfsSAHPoolDatabase;
  try {
    const pool = await getPool();
    // A pool paused by releaseOpfsPool re-arms on the next open.
    if (pool.isPaused()) await pool.unpauseVfs();
    // The pool's file slots are fixed and persistent across sessions
    // (default 6, journals included). Do not pre-reserve dozens of them:
    // every slot is a sync access handle this worker must open and hold.
    // Keep only enough free slots for journal/temp files, both before the
    // constructor takes its database slot and after that slot is consumed.
    await ensureSahpoolHeadroom(pool);
    try {
      db = new pool.OpfsSAHPoolDb(name);
    } catch (e) {
      // The pool's fixed capacity (default 6 slots, persistent across
      // sessions) is exhausted by earlier databases: grow it and retry.
      // A journal file takes a slot too, so grow by several.
      if (Number(pool.getFileCount()) < Number(pool.getCapacity())) {
        throw mapError(sqlite3, e, 'acquire');
      }
      await pool.addCapacity(SAHPOOL_CONSTRUCTOR_RETRY_GROWTH);
      db = new pool.OpfsSAHPoolDb(name);
    }
    await ensureSahpoolHeadroom(pool);
  } catch (e) {
    throw mapError(sqlite3, e, 'acquire');
  }
  const store = makeStore(sqlite3, db);
  try {
    await store.exec('PRAGMA foreign_keys = ON');
    await migrate(store, MIGRATIONS);
  } catch (e) {
    await store.close();
    throw e;
  }
  return store;
}
