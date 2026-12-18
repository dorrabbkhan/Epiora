import { describe, expect, it } from 'vitest';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import {
  estimateText,
  linearCoefficientRows,
  logisticCoefficientRows,
  regressionCommandText,
  termDisplayLabel,
} from './regression-format';

describe('regression result formatting', () => {
  it('term_labels_make_intercept_categorical_and_interaction_terms_readable', () => {
    expect(termDisplayLabel('(intercept)')).toBe('Intercept');
    expect(termDisplayLabel('grp=beta')).toBe('grp = beta');
    expect(termDisplayLabel('x1*grp=beta')).toBe('x1 × grp = beta');
  });

  it('linear_coefficient_rows_carry_term_labels_and_concrete_explain_paths', () => {
    const result: LinearResult = {
      coef: { '(intercept)': 1, 'grp=beta': 2, 'x1*grp=beta': 3 },
      se: { '(intercept)': 0.1, 'grp=beta': 0.2, 'x1*grp=beta': 0.3 },
      t: { '(intercept)': 10, 'grp=beta': 10, 'x1*grp=beta': 10 },
      p: { '(intercept)': 0.1, 'grp=beta': 0.2, 'x1*grp=beta': 0.3 },
      ci_lower: { '(intercept)': 0.8, 'grp=beta': 1.8, 'x1*grp=beta': 2.8 },
      ci_upper: { '(intercept)': 1.2, 'grp=beta': 2.2, 'x1*grp=beta': 3.2 },
      r_squared: 0.5,
      anova: {
        regression: { df: 1, ss: 1, ms: 1 },
        residual: { df: 1, ss: 1, ms: 1 },
        total: { df: 1, ss: 1, ms: 1 },
      },
      f: 1,
      f_p: 0.5,
    };

    const rows = linearCoefficientRows(result);
    expect(rows.map((row) => row.label)).toEqual([
      'Intercept',
      'grp = beta',
      'x1 × grp = beta',
    ]);
    expect(rows[1]?.stats.map((s) => s.path)).toEqual([
      'regress.coef.grp=beta',
      'regress.se.grp=beta',
      'regress.t.grp=beta',
      'regress.p.grp=beta',
      'regress.ci_lower.grp=beta',
      'regress.ci_upper.grp=beta',
    ]);
  });

  it('logistic_coefficient_rows_expose_odds_ratio_explain_paths', () => {
    const test = { stat: 1, df: 1, p: 0.5 };
    const result: LogisticResult = {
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

    expect(logisticCoefficientRows(result)[0]?.stats.map((s) => s.path)).toEqual([
      'logistic.coef.x',
      'logistic.or.x',
      'logistic.or_ci_lower.x',
      'logistic.or_ci_upper.x',
      'logistic.se.x',
      'logistic.z.x',
      'logistic.p.x',
    ]);
  });

  it('command_text_spells_categorical_interaction_and_option_terms_canonically', () => {
    expect(
      regressionCommandText('logistic', {
        dependent: 'y 1',
        terms: [
          { Var: 'x1' },
          { Var: '(grp)' },
          { Interaction: [{ Var: 'x1' }, { Var: '(grp)' }] },
        ],
        weight: null,
        intercept: false,
        conf: 0.95,
      }),
    ).toBe('LOGISTIC [y 1] = x1 (grp) x1*(grp) NOINTERCEPT PVALUE=0.95');
    expect(
      regressionCommandText('regress', {
        dependent: 'y',
        terms: [{ Var: 'x' }],
        weight: 'w',
        intercept: true,
        conf: 0.95,
      }),
    ).toBe('REGRESS y = x WEIGHTVAR=w PVALUE=0.95');
  });

  it('undefined_cells_show_the_reason', () => {
    expect(estimateText({ undefined: 'separation' })).toBe(
      '— (the logistic fit is separated)',
    );
    expect(estimateText({ undefined: 'aliased' })).toBe(
      '— (the model term is aliased)',
    );
  });
});
