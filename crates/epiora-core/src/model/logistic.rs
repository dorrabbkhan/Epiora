//! Unconditional logistic regression by Newton–Raphson/IRLS (v1.2
//! spec §5.2). Outcome recoding, separation, convergence, global tests
//! and Wald statistics follow the owner-reviewed contract in
//! `docs/methods/regression.md`; statistically undefined leaves are
//! `Estimate::Undefined`, never NaN.

use super::design::{ordered_terms, Design};
use super::irls;
use crate::special::{chisq_sf, normal_quantile, normal_sf};
use crate::stats::{Estimate, UndefinedReason};
use crate::EngineError;
use serde::Serialize;
use std::collections::BTreeMap;

type EstimateMap = BTreeMap<String, Estimate>;
type CoefficientMaps = (
    EstimateMap,
    EstimateMap,
    EstimateMap,
    EstimateMap,
    EstimateMap,
    EstimateMap,
    EstimateMap,
);

/// One model chi-square test (`stat`, `df`, `p`).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct LogisticTest {
    /// Test statistic.
    pub stat: Estimate,
    /// Degrees of freedom.
    pub df: Estimate,
    /// Chi-square survival p-value.
    pub p: Estimate,
}

/// A fitted unconditional logistic regression in the registry's tree
/// shape: `coef.<term>`, `or.<term>`, … plus iteration/likelihood,
/// LR/score and cases-included leaves.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct LogisticResult {
    /// Logit coefficients by registry term.
    pub coef: BTreeMap<String, Estimate>,
    /// Odds ratios (`exp(coef)`).
    pub or: BTreeMap<String, Estimate>,
    /// Wald odds-ratio lower confidence limits.
    pub or_ci_lower: BTreeMap<String, Estimate>,
    /// Wald odds-ratio upper confidence limits.
    pub or_ci_upper: BTreeMap<String, Estimate>,
    /// Coefficient standard errors.
    pub se: BTreeMap<String, Estimate>,
    /// Wald z statistics.
    pub z: BTreeMap<String, Estimate>,
    /// Two-sided normal p-values.
    pub p: BTreeMap<String, Estimate>,
    /// Counted IRLS iterations.
    pub iterations: Estimate,
    /// Final −2 log-likelihood.
    pub neg2ll: Estimate,
    /// Likelihood-ratio test against the owner-reviewed null.
    pub lr: LogisticTest,
    /// Rao score test against the same null.
    pub score: LogisticTest,
    /// Rows after listwise deletion.
    pub n_used: Estimate,
    /// Pivot-dropped aliased columns (not part of the registry tree).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dropped: Vec<String>,
}

fn value(x: f64) -> Estimate {
    Estimate::from_f64(x, UndefinedReason::OutOfRange)
}

fn invalid(reason: impl Into<String>) -> EngineError {
    EngineError::InvalidOptions {
        reason: reason.into(),
    }
}

fn unsupported_outcome() -> EngineError {
    EngineError::ModelUnsupportedOption {
        option: "dependent".to_string(),
        reason: "LOGISTIC outcome must be Boolean, numeric 0/1, or numeric 1/2".to_string(),
    }
}

fn validate_design(d: &Design, conf: f64) -> Result<(), EngineError> {
    if !(conf > 0.0 && conf < 1.0) {
        return Err(invalid("model confidence level must be in (0, 1)"));
    }
    if d.x.len() != d.n_used || d.y.len() != d.n_used || d.w.len() != d.n_used {
        return Err(invalid("model design row counts are inconsistent"));
    }
    let p = d.names.len();
    for row in &d.x {
        if row.len() != p {
            return Err(invalid("model design matrix row width is inconsistent"));
        }
        if row.iter().any(|v| !v.is_finite()) {
            return Err(invalid("model design matrix has a non-finite value"));
        }
    }
    if d.y.iter().any(|v| !v.is_finite()) || d.w.iter().any(|v| !v.is_finite()) {
        return Err(invalid("model design has a non-finite outcome or weight"));
    }
    if d.w.iter().any(|w| *w != 1.0) {
        return Err(EngineError::ModelUnsupportedOption {
            option: "WEIGHTVAR".to_string(),
            reason: "LOGISTIC weights are outside the v1.2 scope".to_string(),
        });
    }
    Ok(())
}

/// Recodes the accepted two-level outcome forms to event 1 and
/// non-event 0. A 0/1 or Boolean-coded column stays unchanged; a 1/2
/// numeric column maps 1 → 1 and 2 → 0 (owner-approved divergence).
fn recode_outcome(y: &[f64]) -> Result<Vec<f64>, EngineError> {
    let (mut zero, mut two, mut other) = (false, false, false);
    for v in y {
        if *v == 0.0 {
            zero = true;
        } else if *v == 2.0 {
            two = true;
        } else if *v != 1.0 {
            other = true;
        }
    }
    if other || (zero && two) {
        return Err(unsupported_outcome());
    }
    if two {
        return Ok(y
            .iter()
            .map(|v| if *v == 1.0 { 1.0 } else { 0.0 })
            .collect());
    }
    Ok(y.to_vec())
}

fn insert_undefined(
    term: &str,
    reason: UndefinedReason,
    maps: [&mut BTreeMap<String, Estimate>; 7],
) {
    let estimate = Estimate::Undefined { reason };
    for map in maps {
        map.insert(term.to_string(), estimate.clone());
    }
}

fn undefined_with_same_reason(template: &Estimate) -> Estimate {
    match template {
        Estimate::Value(_) => Estimate::Undefined {
            reason: UndefinedReason::OutOfRange,
        },
        Estimate::Undefined { reason } => Estimate::Undefined { reason: *reason },
    }
}

fn chi_square_test(stat: Estimate, df: f64) -> LogisticTest {
    let df_est = value(df);
    let p = match &stat {
        Estimate::Value(x) => value(chisq_sf(*x, df)),
        Estimate::Undefined { .. } => undefined_with_same_reason(&stat),
    };
    LogisticTest {
        stat,
        df: df_est,
        p,
    }
}

fn global_tests(
    x: &[Vec<f64>],
    y: &[f64],
    rank: usize,
    has_intercept: bool,
    neg2ll: f64,
) -> (LogisticTest, LogisticTest) {
    let n = y.len() as f64;
    let events = y.iter().filter(|v| **v == 1.0).count() as f64;
    let p0 = if has_intercept { events / n } else { 0.5 };
    let null_loglik = events * libm::log(p0) + (n - events) * libm::log(1.0 - p0);
    let null_neg2ll = -2.0 * null_loglik;
    let lr_stat = value(null_neg2ll - neg2ll);
    let offset = if has_intercept { 1 } else { 0 };
    let df = rank.saturating_sub(offset) as f64;

    let mut u = vec![0.0; rank];
    let mut info = vec![vec![0.0; rank]; rank];
    for (i, row) in x.iter().enumerate() {
        let residual = y[i] - p0;
        let weight = p0 * (1.0 - p0);
        for j in 0..rank {
            u[j] += row[j] * residual;
            for k in 0..=j {
                info[j][k] += weight * row[j] * row[k];
            }
        }
    }
    let mut j = 0;
    while j < rank {
        let mut k = 0;
        while k < j {
            info[k][j] = info[j][k];
            k += 1;
        }
        j += 1;
    }
    let score_stat = match irls::solve_spd(&info, &u) {
        Some(solution) => {
            let mut stat = 0.0;
            for (j, rhs) in solution.iter().enumerate() {
                stat += u[j] * rhs;
            }
            value(stat)
        }
        None => Estimate::Undefined {
            reason: UndefinedReason::OutOfRange,
        },
    };
    (
        chi_square_test(lr_stat, df),
        chi_square_test(score_stat, df),
    )
}

fn coefficient_maps(
    d: &Design,
    glm_fit: Option<&irls::RglmFit>,
    separated: bool,
    conf: f64,
) -> Result<CoefficientMaps, EngineError> {
    let mut coef = BTreeMap::new();
    let mut or = BTreeMap::new();
    let mut lower = BTreeMap::new();
    let mut upper = BTreeMap::new();
    let mut se = BTreeMap::new();
    let mut zstat = BTreeMap::new();
    let mut pval = BTreeMap::new();
    let zcrit = normal_quantile((1.0 + conf) / 2.0)
        .ok_or_else(|| invalid("confidence level has no standard-normal critical value"))?;

    for (term, was_dropped) in ordered_terms(&d.names, &d.dropped) {
        if was_dropped {
            insert_undefined(
                &term,
                UndefinedReason::Aliased,
                [
                    &mut coef, &mut or, &mut lower, &mut upper, &mut se, &mut zstat, &mut pval,
                ],
            );
            continue;
        }
        if separated {
            insert_undefined(
                &term,
                UndefinedReason::Separation,
                [
                    &mut coef, &mut or, &mut lower, &mut upper, &mut se, &mut zstat, &mut pval,
                ],
            );
            continue;
        }
        let Some(index) = d.names.iter().position(|name| name == &term) else {
            continue;
        };
        let Some(glm_fit) = glm_fit else {
            insert_undefined(
                &term,
                UndefinedReason::OutOfRange,
                [
                    &mut coef, &mut or, &mut lower, &mut upper, &mut se, &mut zstat, &mut pval,
                ],
            );
            continue;
        };
        let beta_hat = glm_fit.beta[index];
        let variance = glm_fit
            .pivot
            .iter()
            .position(|pivot| *pivot == index)
            .filter(|pos| *pos < glm_fit.rank)
            .and_then(|pos| glm_fit.covariance_diag.get(pos))
            .copied();
        let Some(variance) = variance else {
            insert_undefined(
                &term,
                UndefinedReason::OutOfRange,
                [
                    &mut coef, &mut or, &mut lower, &mut upper, &mut se, &mut zstat, &mut pval,
                ],
            );
            continue;
        };
        let standard_error = libm::sqrt(variance);
        let z = beta_hat / standard_error;
        let ep = 2.0 * normal_sf(libm::fabs(z));
        let ci_lo = beta_hat - zcrit * standard_error;
        let ci_hi = beta_hat + zcrit * standard_error;
        coef.insert(term.clone(), value(beta_hat));
        or.insert(term.clone(), value(libm::exp(beta_hat)));
        lower.insert(term.clone(), value(libm::exp(ci_lo)));
        upper.insert(term.clone(), value(libm::exp(ci_hi)));
        se.insert(term.clone(), value(standard_error));
        zstat.insert(term.clone(), value(z));
        pval.insert(term.clone(), value(ep));
    }
    Ok((coef, or, lower, upper, se, zstat, pval))
}

/// Fits unconditional logistic regression on a design. Accepted
/// outcomes are Boolean/0/1 and numeric 1/2; everything else is a
/// typed `model_unsupported_option`. Separation is a successful result
/// whose coefficient-family estimates are `Undefined { reason:
/// "separation" }`; non-convergence and too few cases are typed errors.
pub fn logistic(d: &Design, conf: f64) -> Result<LogisticResult, EngineError> {
    validate_design(d, conf)?;
    let y = recode_outcome(&d.y)?;
    let rank = d.names.len();
    let events = y.iter().filter(|v| **v == 1.0).count();
    let non_events = y.len() - events;
    if events == 0 || non_events == 0 || d.n_used <= rank {
        return Err(EngineError::ModelTooFewCases {
            n_used: d.n_used as u64,
            rank: rank as u64,
        });
    }

    let intercept = d.names.iter().position(|name| name == "(intercept)");
    let fit = irls::irls(&d.x, &y, intercept).map_err(|e| match e {
        irls::IrlsFailure::NotConverged { iterations } => EngineError::ModelNotConverged {
            iterations: iterations as u64,
        },
    })?;
    let neg2ll = -2.0 * fit.loglik;
    let has_intercept = intercept.is_some();

    let glm_fit = if fit.separated {
        None
    } else {
        irls::r_glm_binomial(&d.x, &y)
    };
    let (coef, or, lower, upper, se, zstat, pval) =
        coefficient_maps(d, glm_fit.as_ref(), fit.separated, conf)?;
    let (lr, score) = global_tests(&d.x, &y, rank, has_intercept, neg2ll);

    Ok(LogisticResult {
        coef,
        or,
        or_ci_lower: lower,
        or_ci_upper: upper,
        se,
        z: zstat,
        p: pval,
        iterations: value(fit.iterations as f64),
        neg2ll: value(neg2ll),
        lr,
        score,
        n_used: value(d.n_used as f64),
        dropped: d.dropped.clone(),
    })
}
