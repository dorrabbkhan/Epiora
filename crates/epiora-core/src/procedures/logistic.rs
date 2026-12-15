//! `logistic` — Epi Info LOGISTIC as a dataset procedure: build the
//! model design, fit unconditional logistic regression by IRLS, and
//! wrap the result in the standard receipt/notes envelope.

use super::{build_receipt, check_ctx, options_json, ProcOutput, RunContext};
use crate::dataset::{Dataset, ValueType};
use crate::model::{design, logistic, LogisticResult, ModelSpec};
use crate::notes::Note;
use crate::stats::{Estimate, UndefinedReason};
use crate::EngineError;
use serde_json::Value as Json;
use std::collections::BTreeMap;

const COEF_FAMILIES: &[&str] = &["coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p"];

fn coefficient_statistics(terms: &[String]) -> Vec<String> {
    let mut statistics = Vec::new();
    for term in terms {
        for family in COEF_FAMILIES {
            statistics.push(format!("logistic.{family}.{term}"));
        }
    }
    statistics.sort();
    statistics
}

fn check_outcome_type(ds: &Dataset, spec: &ModelSpec) -> Result<(), EngineError> {
    match ds.column(&spec.dependent)?.data.value_type() {
        ValueType::Integer | ValueType::Real | ValueType::Boolean => Ok(()),
        _ => Err(EngineError::ModelUnsupportedOption {
            option: "dependent".to_string(),
            reason: "LOGISTIC outcome must be Boolean, numeric 0/1, or numeric 1/2".to_string(),
        }),
    }
}

/// Runs LOGISTIC. Aliased terms keep `Undefined { reason: "aliased" }`
/// and a `model_rank_deficient` note; a separated fit keeps every
/// non-aliased coefficient-family leaf `Undefined { reason:
/// "separation" }` and carries the typed `model_separation` note while
/// still reporting its finite iteration/likelihood/global-test leaves.
pub fn run(
    ds: &Dataset,
    spec: &ModelSpec,
    ctx: &RunContext,
) -> Result<ProcOutput<LogisticResult>, EngineError> {
    check_ctx(ctx)?;
    if spec.weight.is_some() {
        return Err(EngineError::ModelUnsupportedOption {
            option: "WEIGHTVAR".to_string(),
            reason: "LOGISTIC weights are outside the v1.2 scope".to_string(),
        });
    }
    check_outcome_type(ds, spec)?;
    let design = design(ds, spec)?;
    let result = logistic(&design, spec.conf)?;
    let stats: Json = serde_json::to_value(&result).map_err(|e| EngineError::InvalidOptions {
        reason: format!("logistic result does not serialize: {e}"),
    })?;
    let receipt = build_receipt(
        ds,
        "logistic",
        options_json(spec)?,
        &[("logistic", stats)],
        BTreeMap::new(),
        ctx,
    );
    let mut notes = Vec::new();
    if !result.dropped.is_empty() {
        notes.push(Note {
            code: "model_rank_deficient".to_string(),
            statistics: coefficient_statistics(&result.dropped),
            values: BTreeMap::new(),
            suggests: None,
        });
    }
    let separated: Vec<String> = result
        .coef
        .iter()
        .filter(|(_, estimate)| {
            matches!(
                estimate,
                Estimate::Undefined {
                    reason: UndefinedReason::Separation
                }
            )
        })
        .map(|(term, _)| term.clone())
        .collect();
    if !separated.is_empty() {
        notes.push(Note {
            code: "model_separation".to_string(),
            statistics: coefficient_statistics(&separated),
            values: BTreeMap::new(),
            suggests: None,
        });
    }
    Ok(ProcOutput {
        result,
        receipt,
        notes,
    })
}
