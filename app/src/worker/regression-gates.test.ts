import { describe, expect, it } from 'vitest';
import { explainRun, rerun } from './analysis';
import { exportRun } from './export';
import type { Row, Store, Tx } from '../store/types';

function storeWithRun(procedure: 'regress' | 'logistic'): Store {
  const run: Row = {
    id: 'r1',
    project_id: 'p1',
    procedure,
    options: '{}',
    dataset_id: 'ds1',
    dataset_version: 1,
    result: '{}',
    receipt: '{}',
    receipt_hash: '0'.repeat(64),
    command: `${procedure.toUpperCase()} Y = X`,
    notes: '[]',
    created_at: '2026-12-17T00:00:00Z',
    deleted_at: null,
  };
  const store: Store = {
    query: async (sql: string) => (sql.includes('FROM runs') ? [run] : []),
    exec: async () => {},
    transaction: async <T>(fn: (tx: Tx) => Promise<T>) => fn(store),
    close: async () => {},
  };
  return store;
}

describe('regression run action gates', () => {
  it('rerun_export_and_explain_are_typed_unavailable_for_regress_and_logistic', async () => {
    for (const procedure of ['regress', 'logistic'] as const) {
      const store = storeWithRun(procedure);
      await expect(rerun(store, 'r1', 2)).rejects.toMatchObject({
        detail: 'regression_action_unavailable',
      });
      await expect(exportRun(store, 'r1')).rejects.toMatchObject({
        detail: 'regression_action_unavailable',
      });
      await expect(explainRun(store, 'r1', 'coef.X')).rejects.toMatchObject({
        detail: 'regression_action_unavailable',
      });
    }
  });
});
