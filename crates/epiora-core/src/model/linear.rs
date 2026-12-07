//! Linear regression by pivoted Householder QR (v1.2 spec §5.2).
//! Weighted fits solve the row-`sqrt(weight)` problem exactly as R's
//! `lm(weights = …)`; inference uses R WLS residual degrees of freedom
//! (owner decision in docs/methods/regression.md).

use super::design::{ordered_terms, Design};
use super::qr;
use crate::special::{f_sf, t_quantile, t_sf};
use crate::stats::{Estimate, UndefinedReason};
use crate::EngineError;
use serde::Serialize;
use std::collections::BTreeMap;

/// One ANOVA row; every leaf is an `Estimate` so a degenerate model
/// can never emit NaN or infinity.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct LinearAnovaRow {
    /// Degrees of freedom.
    pub df: Estimate,
    /// Sum of squares.
    pub ss: Estimate,
    /// Mean square.
    pub ms: Estimate,
}

/// REGRESS ANOVA table.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct LinearAnova {
    /// Regression row.
    pub regression: LinearAnovaRow,
    /// Residual row.
    pub residual: LinearAnovaRow,
    /// Total row.
    pub total: LinearAnovaRow,
}

/// A fitted linear regression in the registry's tree shape:
/// `coef.<term>`, `se.<term>`, … plus the ANOVA/F/R² leaves.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct LinearResult {
    /// Coefficients by registry term.
    pub coef: BTreeMap<String, Estimate>,
    /// Coefficient standard errors.
    pub se: BTreeMap<String, Estimate>,
    /// Coefficient t statistics.
    pub t: BTreeMap<String, Estimate>,
    /// Two-sided coefficient p-values.
    pub p: BTreeMap<String, Estimate>,
    /// t-based lower confidence limits.
    pub ci_lower: BTreeMap<String, Estimate>,
    /// t-based upper confidence limits.
    pub ci_upper: BTreeMap<String, Estimate>,
    /// Unadjusted R².
    pub r_squared: Estimate,
    /// ANOVA table.
    pub anova: LinearAnova,
    /// Model F statistic.
    pub f: Estimate,
    /// Model F p-value.
    pub f_p: Estimate,
    /// Pivot-dropped aliased columns (not part of the registry tree).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dropped: Vec<String>,
}

fn value(x: f64) -> Estimate {
    Estimate::from_f64(x, UndefinedReason::OutOfRange)
}

fn ratio(num: f64, den: f64) -> Estimate {
    if den == 0.0 {
        Estimate::Undefined {
            reason: UndefinedReason::ZeroVariance,
        }
    } else {
        value(num / den)
    }
}

fn weighted_mean(xs: &[f64], w: &[f64]) -> f64 {
    let mut num = 0.0;
    let mut den = 0.0;
    for i in 0..xs.len() {
        num += w[i] * xs[i];
        den += w[i];
    }
    num / den
}

fn weighted_ss_centered(xs: &[f64], w: &[f64], centre: f64) -> f64 {
    let mut ss = 0.0;
    for i in 0..xs.len() {
        let d = xs[i] - centre;
        ss += w[i] * d * d;
    }
    ss
}

/// Fits linear regression on a design. `conf` is the confidence level
/// for the coefficient intervals; rank-deficient columns stay
/// `Undefined { reason: "aliased" }`.
pub fn linear(d: &Design, conf: f64) -> Result<LinearResult, EngineError> {
    if !(conf > 0.0 && conf < 1.0) {
        return Err(EngineError::InvalidOptions {
            reason: "model confidence level must be in (0, 1)".to_string(),
        });
    }
    let n = d.n_used;
    let p = d.names.len();
    let mut xw = vec![0.0; n * p];
    let mut yw = vec![0.0; n];
    for i in 0..n {
        let root_w = libm::sqrt(d.w[i]);
        yw[i] = d.y[i] * root_w;
        for j in 0..p {
            xw[i + j * n] = d.x[i][j] * root_w;
        }
    }
    let fit = qr::least_squares(xw, n, p, &yw, 1e-7);
    if n <= fit.rank {
        return Err(EngineError::ModelTooFewCases {
            n_used: n as u64,
            rank: fit.rank as u64,
        });
    }

    let rdf = (n - fit.rank) as f64;
    let mut rss = 0.0;
    for r in &fit.residuals {
        rss += r * r;
    }
    let mut fitted = vec![0.0; n];
    for i in 0..n {
        fitted[i] = (yw[i] - fit.residuals[i]) / libm::sqrt(d.w[i]);
    }
    let has_intercept = d.names.first().is_some_and(|name| name == "(intercept)");
    let centre_y = if has_intercept {
        weighted_mean(&d.y, &d.w)
    } else {
        0.0
    };
    let total_ss = weighted_ss_centered(&d.y, &d.w, centre_y);
    let centre_fit = if has_intercept {
        weighted_mean(&fitted, &d.w)
    } else {
        0.0
    };
    let mss = weighted_ss_centered(&fitted, &d.w, centre_fit);
    let total_df = n as f64 - if has_intercept { 1.0 } else { 0.0 };
    let resid_df = rdf;
    let reg_df = total_df - resid_df;
    let reg_ss = total_ss - rss;
    let resvar = rss / resid_df;

    let cov_diag = qr::covariance_diag(&fit.qr, n, fit.rank);
    let mut coef = BTreeMap::new();
    let mut se = BTreeMap::new();
    let mut tstat = BTreeMap::new();
    let mut pval = BTreeMap::new();
    let mut lower = BTreeMap::new();
    let mut upper = BTreeMap::new();
    let tcrit = t_quantile((1.0 + conf) / 2.0, rdf).map_err(|e| EngineError::InvalidOptions {
        reason: format!("confidence level has no t critical value: {e:?}"),
    })?;

    let terms = ordered_terms(&d.names, &d.dropped);
    for (term, was_dropped) in terms {
        let input_col = d.names.iter().position(|name| name == &term);
        let pivoted_pos = input_col.and_then(|col| fit.pivot.iter().position(|piv| *piv == col));
        let estimable = !was_dropped && pivoted_pos.is_some_and(|pos| pos < fit.rank);
        if !estimable {
            for map in [
                &mut coef, &mut se, &mut tstat, &mut pval, &mut lower, &mut upper,
            ] {
                map.insert(
                    term.clone(),
                    Estimate::Undefined {
                        reason: UndefinedReason::Aliased,
                    },
                );
            }
            continue;
        }
        let Some(pos) = pivoted_pos else {
            continue;
        };
        let beta = fit.coefficients[pos];
        let variance = cov_diag[pos] * resvar;
        let standard_error = libm::sqrt(variance);
        let t = beta / standard_error;
        let ep = 2.0 * t_sf(libm::fabs(t), rdf);
        coef.insert(term.clone(), value(beta));
        se.insert(term.clone(), value(standard_error));
        tstat.insert(term.clone(), value(t));
        pval.insert(term.clone(), value(ep));
        lower.insert(term.clone(), value(beta - tcrit * standard_error));
        upper.insert(term.clone(), value(beta + tcrit * standard_error));
    }

    let r2den = mss + rss;
    let r_squared = if r2den == 0.0 {
        Estimate::Undefined {
            reason: UndefinedReason::ZeroVariance,
        }
    } else {
        value(mss / r2den)
    };
    let f = if reg_df <= 0.0 || resvar == 0.0 {
        Estimate::Undefined {
            reason: UndefinedReason::ZeroVariance,
        }
    } else {
        value((mss / reg_df) / resvar)
    };
    let f_p = match f {
        Estimate::Value(x) => value(f_sf(x, reg_df, resid_df)),
        Estimate::Undefined { reason } => Estimate::Undefined { reason },
    };
    let row = |df, ss| LinearAnovaRow {
        df: value(df),
        ss: value(ss),
        ms: ratio(ss, df),
    };
    let mut dropped = d.dropped.clone();
    if fit.rank < p {
        for &pos in &fit.pivot[fit.rank..] {
            let name = d.names[pos].clone();
            if !dropped.contains(&name) {
                dropped.push(name);
            }
        }
    }

    Ok(LinearResult {
        coef,
        se,
        t: tstat,
        p: pval,
        ci_lower: lower,
        ci_upper: upper,
        r_squared,
        anova: LinearAnova {
            regression: row(reg_df, reg_ss),
            residual: row(resid_df, rss),
            total: row(total_df, total_ss),
        },
        f,
        f_p,
        dropped,
    })
}
