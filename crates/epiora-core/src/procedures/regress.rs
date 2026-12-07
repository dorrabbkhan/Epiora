//! `regress` — Epi Info REGRESS as a dataset procedure: build the
//! model design, fit linear regression by QR, and wrap the result in
//! the standard receipt/notes envelope.

use super::{build_receipt, check_ctx, options_json, ProcOutput, RunContext};
use crate::dataset::Dataset;
use crate::model::{design, linear, LinearResult, ModelSpec};
use crate::notes::Note;
use crate::EngineError;
use serde_json::Value as Json;
use std::collections::BTreeMap;

/// Runs REGRESS. The serialized result is already the registry tree
/// (`coef.<term>`, `anova.regression.df`, …); aliased terms are
/// `Undefined { reason: "aliased" }` and the run carries the typed
/// `model_rank_deficient` note rather than failing.
pub fn run(
    ds: &Dataset,
    spec: &ModelSpec,
    ctx: &RunContext,
) -> Result<ProcOutput<LinearResult>, EngineError> {
    check_ctx(ctx)?;
    let design = design(ds, spec)?;
    let result = linear(&design, spec.conf)?;
    let stats: Json = serde_json::to_value(&result).map_err(|e| EngineError::InvalidOptions {
        reason: format!("regress result does not serialize: {e}"),
    })?;
    let receipt = build_receipt(
        ds,
        "regress",
        options_json(spec)?,
        &[("regress", stats)],
        BTreeMap::new(),
        ctx,
    );
    let mut notes = Vec::new();
    if !result.dropped.is_empty() {
        let mut statistics = Vec::new();
        for term in &result.dropped {
            for family in ["coef", "se", "t", "p", "ci_lower", "ci_upper"] {
                statistics.push(format!("regress.{family}.{term}"));
            }
        }
        statistics.sort();
        notes.push(Note {
            code: "model_rank_deficient".to_string(),
            statistics,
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
