//! Minimal regression explain traces (v1.2 Task 4 registry support).
//! Task 8 adds the regression-specific narrative and richer formula
//! decomposition; until then every REGRESS leaf is honestly described
//! as the result of the pivoted-QR least-squares method, with only the
//! run's scalar inputs/computed dimensions carried as trace values.

use super::path::{leaf_estimate, navigate, Segment};
use super::steps::{method, vals};
use super::Explanation;
use crate::dataset::Dataset;
use crate::model::{design, linear, logistic, ModelSpec};
use crate::EngineError;
use serde_json::Value;

/// One fitted REGRESS run every emitted statistic can trace from.
pub struct RegressRun {
    actual: Value,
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
        n_used: design.n_used,
        conf: spec.conf,
    })
}

impl RegressRun {
    /// The trace of one concrete `regress.*` statistic.
    pub fn trace(&self, statistic: &str, sub: &[Segment]) -> Result<Explanation, EngineError> {
        let result = navigate(&self.actual, sub)
            .and_then(leaf_estimate)
            .ok_or_else(|| super::path::unknown(statistic))?;
        Ok(method(
            statistic,
            "method.qr_linear_regression",
            vals(&[
                ("n_used", self.n_used as f64),
                ("confidence_level", self.conf),
            ]),
            result,
        ))
    }
}

/// One fitted LOGISTIC run every emitted statistic can trace from.
pub struct LogisticRun {
    actual: Value,
    n_used: usize,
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
        n_used: design.n_used,
        conf: spec.conf,
    })
}

impl LogisticRun {
    /// The trace of one concrete `logistic.*` statistic.
    pub fn trace(&self, statistic: &str, sub: &[Segment]) -> Result<Explanation, EngineError> {
        let result = navigate(&self.actual, sub)
            .and_then(leaf_estimate)
            .ok_or_else(|| super::path::unknown(statistic))?;
        Ok(method(
            statistic,
            "method.irls_logistic_regression",
            vals(&[
                ("n_used", self.n_used as f64),
                ("confidence_level", self.conf),
            ]),
            result,
        ))
    }
}
