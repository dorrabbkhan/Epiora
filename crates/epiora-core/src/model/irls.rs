//! Newton–Raphson/IRLS numerics for unconditional logistic regression
//! (v1.2 Task 5). One iteration is one Newton update plus evaluation
//! of the updated log-likelihood; there are no ridge retries, matching
//! the owner-reviewed convergence contract in
//! `docs/methods/regression.md`.

/// A completed IRLS fit: either converged under the v1.2 rule or
/// stopped at the update that triggered the v1.2 separation rule.
pub(crate) struct IrlsFit {
    /// Whether separation triggered the stop.
    pub separated: bool,
    /// Counted Newton updates, including the converged/triggering one.
    pub iterations: usize,
    /// Log-likelihood at the stopping coefficient vector.
    pub loglik: f64,
}

/// Why IRLS ended without a fit.
pub(crate) enum IrlsFailure {
    /// The convergence criterion remained unmet, or the Newton system
    /// became singular/non-finite before separation could be classified.
    NotConverged {
        /// Counted updates reached before the stop.
        iterations: usize,
    },
}

fn dot(row: &[f64], beta: &[f64]) -> f64 {
    let mut eta = 0.0;
    for j in 0..beta.len() {
        eta += row[j] * beta[j];
    }
    eta
}

fn logistic_cdf(eta: f64) -> f64 {
    if eta >= 0.0 {
        1.0 / (1.0 + libm::exp(-eta))
    } else {
        let e = libm::exp(eta);
        e / (1.0 + e)
    }
}

/// The stable Bernoulli log-likelihood used by the R reference:
/// `y·eta - (max(eta, 0) + log1p(exp(-abs(eta))))` summed by row.
pub(crate) fn log_likelihood(x: &[Vec<f64>], y: &[f64], beta: &[f64]) -> f64 {
    let mut out = 0.0;
    for (i, row) in x.iter().enumerate() {
        let eta = dot(row, beta);
        out += y[i] * eta - (libm::fmax(eta, 0.0) + libm::log1p(libm::exp(-libm::fabs(eta))));
    }
    out
}

/// Fitted probabilities, score `X'(y-p)` and observed information
/// `X'WX` at `beta`. The symmetric accumulation order is deliberate:
/// it is the order the R reference fixture implements.
pub(crate) fn score_information(
    x: &[Vec<f64>],
    y: &[f64],
    beta: &[f64],
) -> (Vec<f64>, Vec<f64>, Vec<Vec<f64>>) {
    let p_rows = x.len();
    let p_cols = beta.len();
    let mut fitted = Vec::with_capacity(p_rows);
    let mut u = vec![0.0; p_cols];
    let mut info = vec![vec![0.0; p_cols]; p_cols];
    for (i, row) in x.iter().enumerate() {
        let pr = logistic_cdf(dot(row, beta));
        fitted.push(pr);
        let residual = y[i] - pr;
        let weight = pr * (1.0 - pr);
        for j in 0..p_cols {
            u[j] += row[j] * residual;
            for k in 0..=j {
                info[j][k] += weight * row[j] * row[k];
            }
        }
    }
    let mut j = 0;
    while j < p_cols {
        let mut k = 0;
        while k < j {
            info[k][j] = info[j][k];
            k += 1;
        }
        j += 1;
    }
    (fitted, u, info)
}

fn cholesky(a: &[Vec<f64>]) -> Option<Vec<Vec<f64>>> {
    let p = a.len();
    let mut l = vec![vec![0.0; p]; p];
    for i in 0..p {
        for j in 0..=i {
            let mut sum = a[i][j];
            let mut k = 0;
            while k < j {
                sum -= l[i][k] * l[j][k];
                k += 1;
            }
            if i == j {
                if !sum.is_finite() || sum <= 0.0 {
                    return None;
                }
                l[i][j] = libm::sqrt(sum);
            } else {
                l[i][j] = sum / l[j][j];
            }
        }
    }
    Some(l)
}

fn solve_lower(l: &[Vec<f64>], b: &[f64]) -> Vec<f64> {
    let p = b.len();
    let mut z = Vec::with_capacity(p);
    for (i, row) in l.iter().enumerate() {
        let mut sum = b[i];
        for (k, zz) in z.iter().enumerate() {
            sum -= row[k] * zz;
        }
        z.push(sum / row[i]);
    }
    let mut x = vec![0.0; p];
    for i in (0..p).rev() {
        let mut sum = z[i];
        for k in i + 1..p {
            sum -= l[k][i] * x[k];
        }
        x[i] = sum / l[i][i];
    }
    x
}

/// Solves one symmetric positive-definite system by its Cholesky
/// factor. `None` is a numerical singularity, never a panic.
pub(crate) fn solve_spd(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    cholesky(a).map(|l| solve_lower(&l, b))
}

/// The coefficient-family fit of R's `glm(family = binomial)` path.
/// The v1.2 corpus deliberately uses `glm` for coefficient-family
/// oracle values while `logistic.iterations`/`neg2ll` use Epiora's
/// stricter IRLS rule, so this fit is separate from [`irls`]. Its
/// covariance diagonal is in pivoted order, exactly like the final
/// working-matrix QR R's `summary.glm` reads through `chol2inv`.
pub(crate) struct RglmFit {
    /// Coefficients in original design-column order.
    pub beta: Vec<f64>,
    /// Diagonal of the unscaled covariance in QR pivot order.
    pub covariance_diag: Vec<f64>,
    /// Original zero-based column index of each pivoted column.
    pub pivot: Vec<usize>,
    /// Rank of the final weighted fit.
    pub rank: usize,
}

fn deviance_binary(y: &[f64], mu: &[f64]) -> f64 {
    let mut dev = 0.0;
    for i in 0..y.len() {
        if y[i] == 1.0 {
            dev += -2.0 * libm::log(mu[i]);
        } else {
            dev += -2.0 * libm::log(1.0 - mu[i]);
        }
    }
    dev
}

/// Fits the R `glm` binomial-logit coefficient path used by the
/// owner-reviewed fixture oracle: `(y + 0.5) / 2` starting means,
/// weighted least squares by column-pivoted QR, deviance-relative
/// convergence at `1e-8`, and at most 25 iterations. The returned QR
/// is the final pre-update working fit because `summary.glm`'s
/// covariance comes from that decomposition rather than a recomputed
/// inverse at the final coefficients.
pub(crate) fn r_glm_binomial(x: &[Vec<f64>], y: &[f64]) -> Option<RglmFit> {
    let n = y.len();
    if n == 0 || x.len() != n {
        return None;
    }
    let p = x[0].len();
    if x.iter().any(|row| row.len() != p) {
        return None;
    }
    let mut mu = Vec::with_capacity(n);
    let mut eta = Vec::with_capacity(n);
    for value in y {
        let m = (value + 0.5) / 2.0;
        mu.push(m);
        eta.push(libm::log(m / (1.0 - m)));
    }
    let mut dev_old = deviance_binary(y, &mu);
    let mut last: Option<(Vec<f64>, super::qr::QrLs)> = None;
    let mut converged = false;

    for _iteration in 1..=25 {
        let mut z = vec![0.0; n];
        let mut weight = vec![0.0; n];
        for i in 0..n {
            let mu_eta = mu[i] * (1.0 - mu[i]);
            let variance = mu[i] * (1.0 - mu[i]);
            if !variance.is_finite() || variance <= 0.0 || mu_eta == 0.0 {
                return None;
            }
            z[i] = eta[i] + (y[i] - mu[i]) / mu_eta;
            weight[i] = libm::sqrt(mu_eta * mu_eta / variance);
        }
        let mut xw = vec![0.0; n * p];
        let mut zw = vec![0.0; n];
        for (i, row) in x.iter().enumerate() {
            zw[i] = z[i] * weight[i];
            for j in 0..p {
                xw[i + j * n] = row[j] * weight[i];
            }
        }
        let fit = super::qr::least_squares(xw, n, p, &zw, 1e-11);
        let mut beta = vec![0.0; p];
        for (pos, coefficient) in fit.coefficients.iter().enumerate() {
            if pos < fit.rank {
                beta[fit.pivot[pos]] = *coefficient;
            }
        }
        if beta.iter().any(|v| !v.is_finite()) {
            return None;
        }
        for (i, row) in x.iter().enumerate() {
            eta[i] = dot(row, &beta);
            mu[i] = logistic_cdf(eta[i]);
        }
        if mu.iter().any(|v| !v.is_finite() || *v <= 0.0 || *v >= 1.0) {
            return None;
        }
        let dev = deviance_binary(y, &mu);
        if !dev.is_finite() {
            return None;
        }
        let done = libm::fabs(dev - dev_old) / (0.1 + libm::fabs(dev)) < 1e-8;
        dev_old = dev;
        last = Some((beta, fit));
        if done {
            converged = true;
            break;
        }
    }
    if !converged && last.is_none() {
        return None;
    }
    let (beta, fit) = last?;
    Some(RglmFit {
        beta,
        covariance_diag: super::qr::covariance_diag(&fit.qr, n, fit.rank),
        pivot: fit.pivot,
        rank: fit.rank,
    })
}

fn max_abs_update(a: &[f64], b: &[f64]) -> f64 {
    let mut max = 0.0;
    for j in 0..a.len() {
        max = libm::fmax(max, libm::fabs(a[j] - b[j]));
    }
    max
}

fn start_beta(x: &[Vec<f64>], y: &[f64], intercept: Option<usize>) -> Vec<f64> {
    let p = if x.is_empty() { 0 } else { x[0].len() };
    let mut beta = vec![0.0; p];
    let events = y.iter().filter(|v| **v == 1.0).count();
    let non_events = y.len() - events;
    if let Some(col) = intercept {
        if events > 0 && non_events > 0 {
            beta[col] = libm::log(events as f64 / non_events as f64);
        }
    }
    beta
}

/// Runs the owner-reviewed v1.2 IRLS rule: at most 15 Newton updates,
/// convergence iff `0 <= ll_new - ll_old < 1e-5`, separation iff any
/// updated fitted probability is within `1e-8` of 0/1 or the largest
/// absolute coefficient update exceeds 100. Detection is checked before
/// convergence, and the triggering update is the returned fit.
pub(crate) fn irls(
    x: &[Vec<f64>],
    y: &[f64],
    intercept: Option<usize>,
) -> Result<IrlsFit, IrlsFailure> {
    let mut beta = start_beta(x, y, intercept);
    let mut ll_old = log_likelihood(x, y, &beta);
    if !ll_old.is_finite() {
        return Err(IrlsFailure::NotConverged { iterations: 0 });
    }
    for iteration in 1..=15 {
        let (_, u, info) = score_information(x, y, &beta);
        let Some(step) = solve_spd(&info, &u) else {
            return Err(IrlsFailure::NotConverged {
                iterations: iteration,
            });
        };
        if step.iter().any(|v| !v.is_finite()) {
            return Err(IrlsFailure::NotConverged {
                iterations: iteration,
            });
        }
        let mut beta_new = beta.clone();
        for (j, value) in beta_new.iter_mut().enumerate() {
            *value += step[j];
        }
        let ll_new = log_likelihood(x, y, &beta_new);
        if !ll_new.is_finite() {
            return Err(IrlsFailure::NotConverged {
                iterations: iteration,
            });
        }
        let (fitted_new, _, _) = score_information(x, y, &beta_new);
        let separated = fitted_new.iter().any(|p| *p <= 1e-8 || *p >= 1.0 - 1e-8)
            || max_abs_update(&beta_new, &beta) > 100.0;
        if separated {
            return Ok(IrlsFit {
                separated: true,
                iterations: iteration,
                loglik: ll_new,
            });
        }
        let improvement = ll_new - ll_old;
        if (0.0..1e-5).contains(&improvement) {
            return Ok(IrlsFit {
                separated: false,
                iterations: iteration,
                loglik: ll_new,
            });
        }
        beta = beta_new;
        ll_old = ll_new;
    }
    Err(IrlsFailure::NotConverged { iterations: 15 })
}
