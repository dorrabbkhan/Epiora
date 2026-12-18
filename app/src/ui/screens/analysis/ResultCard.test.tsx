import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { Receipt } from '@engine-types/Receipt';
import type { RunRecord } from '../../../worker/api';
import { ResultCard } from './ResultCard';

afterEach(cleanup);

const spec: ModelSpec = {
  dependent: 'Y',
  terms: [{ Var: 'X' }],
  weight: null,
  intercept: true,
  conf: 0.95,
};

const receipt: Receipt = {
  receipt_version: 4,
  project: { id: 'p1', name: 'Project' },
  dataset: { id: 'ds1', version: 1, sha256: '0'.repeat(64) },
  working_view: null,
  procedure: 'regress',
  options: {},
  engine: { name: 'epiora-core', version: 'test', git_sha: 'test' },
  validation: [],
  exclusions: {},
  timestamp: '2026-12-17T00:00:00Z',
  receipt_sha256: '1'.repeat(64),
};

const anovaRow = { df: 1, ss: 1, ms: 1 };
const linear: LinearResult = {
  coef: { '(intercept)': 1, X: 2 },
  se: { '(intercept)': 0.1, X: 0.2 },
  t: { '(intercept)': 10, X: 10 },
  p: { '(intercept)': 0.1, X: 0.1 },
  ci_lower: { '(intercept)': 0.8, X: 1.8 },
  ci_upper: { '(intercept)': 1.2, X: 2.2 },
  r_squared: 0.5,
  anova: { regression: anovaRow, residual: anovaRow, total: anovaRow },
  f: 1,
  f_p: 0.5,
};

const logisticTest = { stat: 1, df: 1, p: 0.5 };
const logistic: LogisticResult = {
  coef: { '(intercept)': 1, X: 2 },
  or: { '(intercept)': 2.7, X: 7.4 },
  or_ci_lower: { '(intercept)': 2, X: 7 },
  or_ci_upper: { '(intercept)': 3, X: 8 },
  se: { '(intercept)': 0.1, X: 0.2 },
  z: { '(intercept)': 10, X: 10 },
  p: { '(intercept)': 0.1, X: 0.1 },
  iterations: 4,
  neg2ll: 20,
  lr: logisticTest,
  score: logisticTest,
  n_used: 10,
};

function modelRun(
  procedure: 'regress' | 'logistic',
  result: LinearResult | LogisticResult,
): RunRecord {
  return {
    id: `run-${procedure}`,
    projectId: 'p1',
    datasetId: 'ds1',
    version: 1,
    procedure,
    options: spec,
    result,
    receipt: { ...receipt, procedure },
    receiptSha256: receipt.receipt_sha256,
    command: `${procedure.toUpperCase()} Y = X PVALUE=0.95`,
    notes: [],
    createdAt: '2026-12-17T00:00:00Z',
    newerVersion: 2,
  };
}

describe('ResultCard regression results', () => {
  it('stored_regress_and_logistic_runs_render_coefficient_tables_with_procedure_actions', () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ResultCard run={modelRun('regress', linear)} datasetName="Oswego" />
        <ResultCard run={modelRun('logistic', logistic)} datasetName="Oswego" />
      </QueryClientProvider>,
    );

    for (const procedure of ['REGRESS', 'LOGISTIC']) {
      const card = screen.getByRole('article', {
        name: `${procedure} Y = X — Oswego v1`,
      });
      expect(within(card).getByRole('table', { name: 'Coefficients' })).toBeInTheDocument();
      const xRow = within(card).getByRole('rowheader', { name: 'X' }).closest('tr');
      expect(xRow).not.toBeNull();
      expect(within(xRow!).getByText('2.000')).toBeInTheDocument();
      if (procedure === 'LOGISTIC') {
        expect(within(xRow!).getByText('7.400')).toBeInTheDocument();
      } else {
        expect(within(card).getByRole('columnheader', { name: 'CI' })).toBeInTheDocument();
      }
      expect(within(card).getAllByRole('button', { name: 'Explain' }).length).toBeGreaterThan(0);
      expect(within(card).getByRole('button', { name: 'Rerun on v2' })).toBeEnabled();
      expect(within(card).getByRole('button', { name: 'Export to R' })).toBeEnabled();
      expect(within(card).getByRole('button', { name: 'Delete result' })).toBeEnabled();
    }
  });

  it('undefined_regress_fit_reason_is_visible_text', () => {
    const zeroVariance: LinearResult = {
      ...linear,
      r_squared: { undefined: 'zero_variance' },
      f: { undefined: 'zero_variance' },
      f_p: { undefined: 'zero_variance' },
    };
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ResultCard run={modelRun('regress', zeroVariance)} datasetName="Oswego" />
      </QueryClientProvider>,
    );

    const card = screen.getByRole('article', {
      name: 'REGRESS Y = X — Oswego v1',
    });
    const fit = within(card).getByRole('table', { name: 'Model fit' });
    const row = within(fit).getByRole('rowheader', { name: 'R²' }).closest('tr');
    expect(row).not.toBeNull();
    const estimateCell = within(row!).getAllByRole('cell')[0];
    expect(estimateCell).toHaveTextContent('— (the values carry no variance)');
    expect(estimateCell?.querySelector('span')).toBeNull();
  });
});
