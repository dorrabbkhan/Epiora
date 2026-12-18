// REGRESS/LOGISTIC display formatting (v1.2 plan Task 9): registry
// term keys become readable row labels, canonical model options become
// the same re-parseable command spelling the worker stores, and every
// coefficient/model-fit row carries the concrete explain paths of the
// leaves it displays. Undefined estimates render their reason as
// visible text — regression separation and aliasing must never look
// like a missing number with hidden context.
import type { Estimate } from '@engine-types/Estimate';
import type { LinearAnovaRow } from '@engine-types/LinearAnovaRow';
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { Term } from '@engine-types/Term';
import type { ExplainStat } from '../../../explain';
import { formatNumber } from '../../format';
import { t } from '../../strings';
import type { StatRow } from './stats-table';

export interface RegressionCoefficientRow {
  key: string;
  label: string;
  coef: Estimate;
  se: Estimate;
  test: Estimate;
  p: Estimate;
  stats: ExplainStat[];
  ciLower?: Estimate;
  ciUpper?: Estimate;
  oddsRatio?: Estimate;
  orCiLower?: Estimate;
  orCiUpper?: Estimate;
}

export interface RegressionAnovaRow {
  key: string;
  label: string;
  df: Estimate;
  ss: Estimate;
  ms: Estimate;
  stats: ExplainStat[];
}

function stat(path: string, label: string): ExplainStat {
  return { path, label };
}

function at(values: Record<string, Estimate>, key: string): Estimate {
  return values[key]!;
}

/** The readable form of one registry term key — `(intercept)`,
 *  `grp=beta` and `x1*grp=beta` are engine keys, not user text. */
export function termDisplayLabel(key: string): string {
  if (key === '(intercept)') return t.analysis.interceptTerm;
  return key.replaceAll('*', ' × ').replaceAll('=', ' = ');
}

/** One estimate as visible cell text. Unlike the older shared table
 *  renderer, the undefined reason is not visually hidden: separation
 *  and aliasing are the regression result, not metadata. */
export function estimateText(
  estimate: Estimate,
  kind: 'estimate' | 'p' = 'estimate',
): string {
  if (typeof estimate === 'number') return formatNumber(estimate, kind);
  return `— (${t.analysis.undefinedReason[estimate.undefined]})`;
}

export function intervalText(lower: Estimate, upper: Estimate): string {
  return `${estimateText(lower)} – ${estimateText(upper)}`;
}

/** REGRESS coefficient rows in registry order, with every displayed
 *  leaf's concrete explain path in display order. */
export function linearCoefficientRows(result: LinearResult): RegressionCoefficientRow[] {
  return Object.keys(result.coef).map((key) => ({
    key,
    label: termDisplayLabel(key),
    coef: at(result.coef, key),
    se: at(result.se, key),
    test: at(result.t, key),
    p: at(result.p, key),
    ciLower: at(result.ci_lower, key),
    ciUpper: at(result.ci_upper, key),
    stats: [
      stat(`regress.coef.${key}`, 'Coefficient'),
      stat(`regress.se.${key}`, 'Standard error'),
      stat(`regress.t.${key}`, 't statistic'),
      stat(`regress.p.${key}`, 'p-value'),
      stat(`regress.ci_lower.${key}`, 'Lower confidence limit'),
      stat(`regress.ci_upper.${key}`, 'Upper confidence limit'),
    ],
  }));
}

/** LOGISTIC coefficient rows in registry order. */
export function logisticCoefficientRows(result: LogisticResult): RegressionCoefficientRow[] {
  return Object.keys(result.coef).map((key) => ({
    key,
    label: termDisplayLabel(key),
    coef: at(result.coef, key),
    oddsRatio: at(result.or, key),
    orCiLower: at(result.or_ci_lower, key),
    orCiUpper: at(result.or_ci_upper, key),
    se: at(result.se, key),
    test: at(result.z, key),
    p: at(result.p, key),
    stats: [
      stat(`logistic.coef.${key}`, 'Coefficient'),
      stat(`logistic.or.${key}`, 'Odds ratio'),
      stat(`logistic.or_ci_lower.${key}`, 'Odds-ratio lower confidence limit'),
      stat(`logistic.or_ci_upper.${key}`, 'Odds-ratio upper confidence limit'),
      stat(`logistic.se.${key}`, 'Standard error'),
      stat(`logistic.z.${key}`, 'Z statistic'),
      stat(`logistic.p.${key}`, 'p-value'),
    ],
  }));
}

/** REGRESS model-fit rows for the generic statistics table. */
export function linearFitRows(result: LinearResult): StatRow[] {
  return [
    {
      label: 'R²',
      estimate: result.r_squared,
      stats: [stat('regress.r_squared', 'R²')],
    },
    {
      label: t.analysis.fStat,
      estimate: result.f,
      p: result.f_p,
      stats: [
        stat('regress.f', 'F statistic'),
        stat('regress.f_p', 'F p-value'),
      ],
    },
  ];
}

function anovaRow(
  key: 'regression' | 'residual' | 'total',
  label: string,
  row: LinearAnovaRow,
): RegressionAnovaRow {
  return {
    key,
    label,
    df: row.df,
    ss: row.ss,
    ms: row.ms,
    stats: [
      stat(`regress.anova.${key}.df`, 'Degrees of freedom'),
      stat(`regress.anova.${key}.ss`, 'Sum of squares'),
      stat(`regress.anova.${key}.ms`, 'Mean square'),
    ],
  };
}

export function linearAnovaRows(result: LinearResult): RegressionAnovaRow[] {
  return [
    anovaRow('regression', t.analysis.anovaRegression, result.anova.regression),
    anovaRow('residual', t.analysis.anovaResidual, result.anova.residual),
    anovaRow('total', t.analysis.totalCol, result.anova.total),
  ];
}

/** LOGISTIC iteration, likelihood and model-test rows. */
export function logisticFitRows(result: LogisticResult): StatRow[] {
  return [
    {
      label: t.analysis.casesIncluded,
      estimate: result.n_used,
      stats: [stat('logistic.n_used', 'Cases included')],
    },
    {
      label: t.analysis.iterations,
      estimate: result.iterations,
      stats: [stat('logistic.iterations', 'Iterations')],
    },
    {
      label: t.analysis.neg2ll,
      estimate: result.neg2ll,
      stats: [stat('logistic.neg2ll', '−2 log-likelihood')],
    },
    {
      label: t.analysis.lrChi,
      estimate: result.lr.stat,
      p: result.lr.p,
      stats: [
        stat('logistic.lr.stat', 'Likelihood-ratio χ²'),
        stat('logistic.lr.p', 'Likelihood-ratio p-value'),
      ],
    },
    {
      label: `${t.analysis.lrChi} ${t.analysis.dfLabel}`,
      estimate: result.lr.df,
      stats: [stat('logistic.lr.df', 'Likelihood-ratio df')],
    },
    {
      label: t.analysis.scoreChi,
      estimate: result.score.stat,
      p: result.score.p,
      stats: [
        stat('logistic.score.stat', 'Score χ²'),
        stat('logistic.score.p', 'Score p-value'),
      ],
    },
    {
      label: `${t.analysis.scoreChi} ${t.analysis.dfLabel}`,
      estimate: result.score.df,
      stats: [stat('logistic.score.df', 'Score df')],
    },
  ];
}

function spellIdent(name: string): string {
  return /^[A-Za-z_@][A-Za-z0-9_@#$]*(\.[A-Za-z_@][A-Za-z0-9_@#$]*)*$/.test(name)
    ? name
    : `[${name}]`;
}

function spellVar(name: string): string {
  return name.startsWith('(') && name.endsWith(')')
    ? `(${spellIdent(name.slice(1, -1))})`
    : spellIdent(name);
}

function termText(term: Term): string {
  if ('Var' in term) return spellVar(term.Var);
  if ('Level' in term) return `${spellIdent(term.Level.var)}=${term.Level.level}`;
  return term.Interaction.map(termText).join('*');
}

/** Canonical, re-parseable REGRESS/LOGISTIC command text — the same
 *  spelling `app/src/worker/lang-model.ts` stores for program runs. */
export function regressionCommandText(
  procedure: 'regress' | 'logistic',
  spec: ModelSpec,
): string {
  const words = [
    procedure.toUpperCase(),
    spellIdent(spec.dependent),
    '=',
    ...spec.terms.map(termText),
  ];
  if (spec.weight !== null) words.push(`WEIGHTVAR=${spellIdent(spec.weight)}`);
  if (!spec.intercept) words.push('NOINTERCEPT');
  words.push(`PVALUE=${spec.conf}`);
  return words.join(' ');
}
