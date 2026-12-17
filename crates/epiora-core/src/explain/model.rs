//! Regression explain traces (v1.2 Task 8). Both model families are
//! method-computed: REGRESS coefficients and their Wald/t summaries
//! come from one pivoted-QR least-squares fit, and LOGISTIC's global
//! and coefficient-family statistics come from the owner-approved
//! IRLS/R-glm hybrid. Explain therefore uses one honest method step
//! per leaf, but the step now names the regression statistic family
//! and carries the fitted quantities that interpret it rather than
//! only `n_used` and the confidence level.

use super::path::{leaf_estimate, navigate, Segment};
use super::steps::{method, vals, Vals};
use super::Explanation;
use crate::dataset::Dataset;
use crate::model::{
    design, linear, logistic, LinearAnovaRow, LinearResult, LogisticResult, ModelSpec,
};
use crate::stats::Estimate;
use crate::EngineError;
use serde_json::Value;

fn estimate_number(estimate: &Estimate) -> Option<f64> {
    match estimate {
        Estimate::Value(x) if x.is_finite() => Some(*x),
        _ => None,
    }
}

fn push_estimate(pairs: &mut Vec<(&'static str, f64)>, key: &'static str, estimate: &Estimate) {
    if let Some(x) = estimate_number(estimate) {
        pairs.push((key, x));
    }
}

fn push_row(pairs: &mut Vec<(&'static str, f64)>, prefix: &'static str, row: &LinearAnovaRow) {
    let df_key = match prefix {
        "regression" => "regression_df",
        "residual" => "residual_df",
        _ => "total_df",
    };
    let ss_key = match prefix {
        "regression" => "regression_ss",
        "residual" => "residual_ss",
        _ => "total_ss",
    };
    let ms_key = match prefix {
        "regression" => "regression_ms",
        "residual" => "residual_ms",
        _ => "total_ms",
    };
    push_estimate(pairs, df_key, &row.df);
    push_estimate(pairs, ss_key, &row.ss);
    push_estimate(pairs, ms_key, &row.ms);
}

fn term_key(sub: &[Segment]) -> Option<&str> {
    Some(sub.get(1)?.key.as_str())
}

fn linear_coefficient_values(
    result: &LinearResult,
    term: &str,
    n_used: usize,
    conf: f64,
) -> Vec<(&'static str, f64)> {
    let mut pairs = vec![("n_used", n_used as f64), ("confidence_level", conf)];
    push_estimate(&mut pairs, "residual_df", &result.anova.residual.df);
    if let Some(estimate) = result.coef.get(term) {
        push_estimate(&mut pairs, "coefficient", estimate);
    }
    if let Some(estimate) = result.se.get(term) {
        push_estimate(&mut pairs, "standard_error", estimate);
    }
    if let Some(estimate) = result.t.get(term) {
        push_estimate(&mut pairs, "t_statistic", estimate);
    }
    pairs
}

fn linear_fit_values(result: &LinearResult, n_used: usize) -> Vec<(&'static str, f64)> {
    let mut pairs = vec![("n_used", n_used as f64)];
    push_row(&mut pairs, "regression", &result.anova.regression);
    push_row(&mut pairs, "residual", &result.anova.residual);
    push_row(&mut pairs, "total", &result.anova.total);
    push_estimate(&mut pairs, "r_squared", &result.r_squared);
    push_estimate(&mut pairs, "f_statistic", &result.f);
    pairs
}

/// One fitted REGRESS run every emitted statistic can trace from.
pub struct RegressRun {
    actual: Value,
    result: LinearResult,
    n_used: usize,
    conf: f64,
}

/// Runs REGRESS once for explain tracing.
pub fn run(ds: &Dataset, options: &Value) -> Result<RegressRun, EngineError> {
    let spec: ModelSpec =
        serde_json::from_value(options.clone()).map_err(|e| EngineError::InvalidOptions {
            reason: format!("regress explain options are not a ModelSpec: {e}"),
        })?;
    let design = design(ds, &spec)?;
    let result = linear(&design, spec.conf)?;
    let actual = serde_json::to_value(&result).map_err(|e| EngineError::InvalidOptions {
        reason: format!("regress result does not serialize: {e}"),
    })?;
    Ok(RegressRun {
        actual,
        result,
        n_used: design.n_used,
        conf: spec.conf,
    })
}

impl RegressRun {
    fn trace_parts(&self, sub: &[Segment]) -> Option<(&'static str, Vals)> {
        let family = sub.first()?.key.as_str();
        let formula = match family {
            "coef" => "method.regress_coefficient",
            "se" => "method.regress_coefficient_se",
            "t" | "p" => "method.regress_coefficient_test",
            "ci_lower" | "ci_upper" => "method.regress_confidence_limit",
            "r_squared" | "anova" | "f" | "f_p" => "method.regress_model_fit",
            _ => return None,
        };
        let pairs = match family {
            "coef" | "se" | "t" | "p" | "ci_lower" | "ci_upper" => {
                linear_coefficient_values(&self.result, term_key(sub)?, self.n_used, self.conf)
            }
            _ => linear_fit_values(&self.result, self.n_used),
        };
        Some((formula, vals(&pairs)))
    }

    /// The trace of one concrete `regress.*` statistic.
    pub fn trace(&self, statistic: &str, sub: &[Segment]) -> Result<Explanation, EngineError> {
        let result = navigate(&self.actual, sub)
            .and_then(leaf_estimate)
            .ok_or_else(|| super::path::unknown(statistic))?;
        let (formula, values) = self
            .trace_parts(sub)
            .ok_or_else(|| super::path::unknown(statistic))?;
        Ok(method(statistic, formula, values, result))
    }
}

fn logistic_coefficient_values(
    result: &LogisticResult,
    term: &str,
    conf: f64,
) -> Vec<(&'static str, f64)> {
    let mut pairs = vec![("confidence_level", conf)];
    push_estimate(&mut pairs, "n_used", &result.n_used);
    push_estimate(&mut pairs, "iterations", &result.iterations);
    if let Some(estimate) = result.coef.get(term) {
        push_estimate(&mut pairs, "coefficient", estimate);
    }
    if let Some(estimate) = result.se.get(term) {
        push_estimate(&mut pairs, "standard_error", estimate);
    }
    if let Some(estimate) = result.z.get(term) {
        push_estimate(&mut pairs, "z_statistic", estimate);
    }
    pairs
}

fn logistic_odds_values(
    result: &LogisticResult,
    term: &str,
    conf: f64,
) -> Vec<(&'static str, f64)> {
    let mut pairs = logistic_coefficient_values(result, term, conf);
    if let Some(estimate) = result.or.get(term) {
        push_estimate(&mut pairs, "odds_ratio", estimate);
    }
    pairs
}

fn logistic_test_values(result: &LogisticResult) -> Vec<(&'static str, f64)> {
    let mut pairs = Vec::new();
    push_estimate(&mut pairs, "n_used", &result.n_used);
    push_estimate(&mut pairs, "iterations", &result.iterations);
    push_estimate(&mut pairs, "neg2_log_likelihood", &result.neg2ll);
    push_estimate(&mut pairs, "lr_statistic", &result.lr.stat);
    push_estimate(&mut pairs, "lr_df", &result.lr.df);
    push_estimate(&mut pairs, "score_statistic", &result.score.stat);
    push_estimate(&mut pairs, "score_df", &result.score.df);
    pairs
}

/// One fitted LOGISTIC run every emitted statistic can trace from.
pub struct LogisticRun {
    actual: Value,
    result: LogisticResult,
    conf: f64,
}

/// Runs LOGISTIC once for explain tracing.
pub fn run_logistic(ds: &Dataset, options: &Value) -> Result<LogisticRun, EngineError> {
    let spec: ModelSpec =
        serde_json::from_value(options.clone()).map_err(|e| EngineError::InvalidOptions {
            reason: format!("logistic explain options are not a ModelSpec: {e}"),
        })?;
    let design = design(ds, &spec)?;
    let result = logistic(&design, spec.conf)?;
    let actual = serde_json::to_value(&result).map_err(|e| EngineError::InvalidOptions {
        reason: format!("logistic result does not serialize: {e}"),
    })?;
    Ok(LogisticRun {
        actual,
        result,
        conf: spec.conf,
    })
}

impl LogisticRun {
    fn trace_parts(&self, sub: &[Segment]) -> Option<(&'static str, Vals)> {
        let family = sub.first()?.key.as_str();
        let formula = match family {
            "coef" => "method.logistic_coefficient",
            "or" | "or_ci_lower" | "or_ci_upper" => "method.logistic_odds_ratio",
            "se" | "z" | "p" => "method.logistic_coefficient_test",
            "iterations" | "neg2ll" | "lr" | "score" | "n_used" => "method.logistic_model_test",
            _ => return None,
        };
        let pairs = match family {
            "coef" | "se" | "z" | "p" => {
                logistic_coefficient_values(&self.result, term_key(sub)?, self.conf)
            }
            "or" | "or_ci_lower" | "or_ci_upper" => {
                logistic_odds_values(&self.result, term_key(sub)?, self.conf)
            }
            _ => logistic_test_values(&self.result),
        };
        Some((formula, vals(&pairs)))
    }

    /// The trace of one concrete `logistic.*` statistic.
    pub fn trace(&self, statistic: &str, sub: &[Segment]) -> Result<Explanation, EngineError> {
        let result = navigate(&self.actual, sub)
            .and_then(leaf_estimate)
            .ok_or_else(|| super::path::unknown(statistic))?;
        let (formula, values) = self
            .trace_parts(sub)
            .ok_or_else(|| super::path::unknown(statistic))?;
        Ok(method(statistic, formula, values, result))
    }
}
