// Regression method templates (v1.2 plan Task 8): linear and
// logistic regression statistics are produced by a whole-model fit,
// not by independent closed-form calculations. The traces are
// therefore `method.*` steps: the panel explains the fitted quantity
// and lists the fit outputs the engine returned, without pretending
// that a QR or IRLS fit is a one-line formula.
import type { FormulaTemplate } from '../index.ts';

const METHODS_DOC = 'docs/methods/regression.md';
const LINEAR_SOURCE = `R lm / pivoted Householder QR; ${METHODS_DOC}.`;
const LOGISTIC_SOURCE = `R glm / Epiora IRLS; ${METHODS_DOC}.`;

interface RegressionMethod {
  words: string;
  source: string;
}

const INFO: Record<string, RegressionMethod> = {
  'method.regress_coefficient': {
    words:
      'The coefficient is the fitted change in the mean outcome for ' +
      'a one-unit change in that term while the other model terms stay ' +
      'fixed. A categorical term is compared with its reference level, ' +
      'the first ordered non-missing level. The fit assumes independent ' +
      'rows and a correctly specified additive mean; its tests and ' +
      'intervals also assume constant error variance and approximately ' +
      'normal errors.',
    source: LINEAR_SOURCE,
  },
  'method.regress_coefficient_se': {
    words:
      'The standard error comes from the diagonal of the fitted ' +
      'coefficient covariance matrix, scaled by the residual mean ' +
      'square. Aliased terms have no estimable coefficient or standard ' +
      'error.',
    source: LINEAR_SOURCE,
  },
  'method.regress_coefficient_test': {
    words:
      'The coefficient test is the Wald t statistic, coefficient ' +
      'divided by its standard error, with a two-sided p-value from ' +
      'the t distribution on the residual degrees of freedom.',
    source: LINEAR_SOURCE,
  },
  'method.regress_confidence_limit': {
    words:
      'The confidence limits are Wald limits: the coefficient plus or ' +
      'minus the critical t value times its standard error, using the ' +
      'residual degrees of freedom and the selected confidence level.',
    source: LINEAR_SOURCE,
  },
  'method.regress_model_fit': {
    words:
      'R², the ANOVA table and the model F test summarize the same ' +
      'least-squares fit. Weighted fits use R’s weighted least-squares ' +
      'degrees of freedom; a model without an intercept uses the ' +
      'uncentred total sum of squares.',
    source: LINEAR_SOURCE,
  },
  'method.logistic_coefficient': {
    words:
      'The coefficient is the fitted change in the log odds of the ' +
      'outcome for a one-unit change in that term while the other ' +
      'model terms stay fixed. A categorical term is compared with ' +
      'its reference level, the first ordered non-missing level. The ' +
      'fit assumes independent Bernoulli rows and a correctly specified ' +
      'additive logit predictor.',
    source: LOGISTIC_SOURCE,
  },
  'method.logistic_odds_ratio': {
    words:
      'The odds ratio is the exponential of the logit coefficient: ' +
      'the multiplicative change in odds for a one-unit change, or ' +
      'versus the reference category for a categorical term. Its ' +
      'confidence limits are Wald-only limits: the coefficient interval ' +
      'endpoints are exponentiated after applying the standard-normal ' +
      'critical value.',
    source: LOGISTIC_SOURCE,
  },
  'method.logistic_coefficient_test': {
    words:
      'The coefficient test is the Wald z statistic, coefficient ' +
      'divided by its standard error, with a two-sided p-value from ' +
      'the standard-normal distribution. Separation makes these ' +
      'coefficient-family statistics undefined.',
    source: LOGISTIC_SOURCE,
  },
  'method.logistic_model_test': {
    words:
      'The iteration count and −2 log-likelihood come from Epiora’s ' +
      'fixed IRLS convergence rule. The likelihood-ratio and rank-' +
      'aware Rao score tests compare the fitted model with the ' +
      'owner-approved null model; they remain reported when ' +
      'separation makes coefficients undefined.',
    source: LOGISTIC_SOURCE,
  },
};

const noMath = (): string => '';
const noCompute = (): number => NaN;

export const REGRESSION: Record<string, FormulaTemplate> = Object.fromEntries(
  Object.entries(INFO).map(([id, { words, source }]) => [
    id,
    { id, words, mathml: noMath, compute: noCompute, source },
  ]),
);
