import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Explanation } from '@engine-types/Explanation';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import {
  linearCoefficientRows,
  linearFitRows,
  logisticCoefficientRows,
} from '../ui/screens/analysis/regression-format';
import { ExplainPanel, type ExplainStat } from './ExplainPanel';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    hash,
    children,
  }: {
    to: string;
    hash?: string | undefined;
    children?: ReactNode;
  }) => <a href={hash === undefined ? to : `${to}#${hash}`}>{children}</a>,
}));

afterEach(cleanup);

const anovaRow = { df: 1, ss: 1, ms: 1 };

function linearResult(): LinearResult {
  return {
    coef: { x: 2 },
    se: { x: 0.2 },
    t: { x: 10 },
    p: { x: 0.1 },
    ci_lower: { x: 1.8 },
    ci_upper: { x: 2.2 },
    r_squared: 0.5,
    anova: { regression: anovaRow, residual: anovaRow, total: anovaRow },
    f: 1,
    f_p: 0.5,
  };
}

function logisticResult(): LogisticResult {
  const test = { stat: 1, df: 1, p: 0.5 };
  return {
    coef: { x: 2 },
    or: { x: 7.4 },
    or_ci_lower: { x: 7 },
    or_ci_upper: { x: 8 },
    se: { x: 0.2 },
    z: { x: 10 },
    p: { x: 0.1 },
    iterations: 4,
    neg2ll: 20,
    lr: test,
    score: test,
    n_used: 10,
  };
}

function pendingTrace(): Promise<Explanation> {
  return new Promise<Explanation>(() => {});
}

function renderPanel(stats: ExplainStat[]): HTMLElement {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ExplainPanel
        title="x"
        stats={stats}
        fetchTrace={pendingTrace}
        keyParts={['test']}
        onClose={() => {}}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole('link', {
    name: "See this statistic's validation entry",
  });
}

describe('ExplainPanel validation links', () => {
  it('regress_coefficient_link_uses_the_wildcard_registry_id', () => {
    const row = linearCoefficientRows(linearResult())[0]!;
    expect(renderPanel(row.stats)).toHaveAttribute(
      'href',
      '/validation#regress.coef.<term>',
    );
  });

  it('logistic_coefficient_link_uses_the_wildcard_registry_id', () => {
    const row = logisticCoefficientRows(logisticResult())[0]!;
    expect(renderPanel(row.stats)).toHaveAttribute(
      'href',
      '/validation#logistic.coef.<term>',
    );
  });

  it('non_coefficient_link_keeps_the_concrete_registry_id', () => {
    const row = linearFitRows(linearResult())[0]!;
    expect(renderPanel(row.stats!)).toHaveAttribute(
      'href',
      '/validation#regress.r_squared',
    );
  });
});
