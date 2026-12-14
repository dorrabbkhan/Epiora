//! Column-pivoted Householder QR least squares, following the
//! LINPACK `dqrdc2`/`dqrls` algorithm R's `lm.fit` uses (R's pivot
//! tolerance is `1e-7`; docs/methods/regression.md). The normal
//! equations are never formed for the fit itself (v1.2 spec §5.2).

/// The pivoted QR least-squares factorization of one right-hand side.
pub(crate) struct QrLs {
    /// LINPACK's compact QR, column-major with leading dimension `n`.
    pub qr: Vec<f64>,
    /// Original zero-based column index of each pivoted column.
    pub pivot: Vec<usize>,
    /// Number of estimable columns.
    pub rank: usize,
    /// Coefficients in pivoted order; entries after `rank` are zero.
    pub coefficients: Vec<f64>,
    /// Residuals of the (possibly weighted) problem passed in.
    pub residuals: Vec<f64>,
}

fn ddot(n: usize, x: &[f64], xoff: usize, y: &[f64], yoff: usize) -> f64 {
    let mut sum = 0.0;
    for i in 0..n {
        sum += x[xoff + i] * y[yoff + i];
    }
    sum
}

fn daxpy(n: usize, a: f64, x: &[f64], xoff: usize, y: &mut [f64], yoff: usize) {
    if a == 0.0 {
        return;
    }
    for i in 0..n {
        y[yoff + i] += a * x[xoff + i];
    }
}

fn dnrm2(n: usize, x: &[f64], off: usize) -> f64 {
    if n == 0 {
        return 0.0;
    }
    let mut scale = 0.0;
    let mut ssq = 1.0;
    for i in 0..n {
        let xi = x[off + i];
        if xi != 0.0 {
            let ax = libm::fabs(xi);
            if scale < ax {
                let ratio = scale / ax;
                ssq = 1.0 + ssq * ratio * ratio;
                scale = ax;
            } else {
                let ratio = ax / scale;
                ssq += ratio * ratio;
            }
        }
    }
    scale * libm::sqrt(ssq)
}

fn cycle<T: Copy>(v: &mut [T], from: usize) {
    let last = v.len() - 1;
    let t = v[from];
    for j in from + 1..=last {
        v[j - 1] = v[j];
    }
    v[last] = t;
}

fn cycle_column(x: &mut [f64], n: usize, p: usize, from: usize) {
    for i in 0..n {
        let t = x[i + from * n];
        for j in from + 1..p {
            x[i + (j - 1) * n] = x[i + j * n];
        }
        x[i + (p - 1) * n] = t;
    }
}

/// R's modified LINPACK `dqrdc2`: negligible columns are cycled to
/// the right edge; a column is negligible when its remaining norm is
/// below `tol` times its original norm.
fn dqrdc2(x: &mut [f64], n: usize, p: usize, tol: f64) -> (usize, Vec<f64>, Vec<usize>) {
    let mut qraux = vec![0.0; p];
    let mut work1 = vec![0.0; p];
    let mut work2 = vec![0.0; p];
    let mut pivot: Vec<usize> = (0..p).collect();
    for j in 0..p {
        qraux[j] = dnrm2(n, x, j * n);
        work1[j] = qraux[j];
        work2[j] = qraux[j];
        if work2[j] == 0.0 {
            work2[j] = 1.0;
        }
    }

    let lup = n.min(p);
    let mut k = p + 1;
    for l1 in 1..=lup {
        let l = l1 - 1;
        loop {
            if l1 >= k || qraux[l] >= work2[l] * tol {
                break;
            }
            cycle_column(x, n, p, l);
            cycle(&mut pivot, l);
            cycle(&mut qraux, l);
            cycle(&mut work1, l);
            cycle(&mut work2, l);
            k -= 1;
        }
        if l1 != n {
            let mut nrmxl = dnrm2(n - l, x, l * n + l);
            if nrmxl != 0.0 {
                if x[l + l * n] != 0.0 {
                    nrmxl = libm::copysign(nrmxl, x[l + l * n]);
                }
                let scale = 1.0 / nrmxl;
                for i in l..n {
                    x[i + l * n] *= scale;
                }
                x[l + l * n] += 1.0;

                for j in l + 1..p {
                    let t = -ddot(n - l, x, l * n + l, x, j * n + l) / x[l + l * n];
                    for i in l..n {
                        x[i + j * n] += t * x[i + l * n];
                    }
                    if qraux[j] != 0.0 {
                        let ratio = libm::fabs(x[l + j * n]) / qraux[j];
                        let mut tt = 1.0 - ratio * ratio;
                        if tt < 0.0 {
                            tt = 0.0;
                        }
                        if libm::fabs(tt) >= 1e-6 {
                            qraux[j] *= libm::sqrt(tt);
                        } else {
                            qraux[j] = if l + 1 < n {
                                dnrm2(n - l - 1, x, j * n + l + 1)
                            } else {
                                0.0
                            };
                            work1[j] = qraux[j];
                        }
                    }
                }
                qraux[l] = x[l + l * n];
                x[l + l * n] = -nrmxl;
            }
        }
    }
    (k.saturating_sub(1).min(n), qraux, pivot)
}

fn apply_qty(qr: &[f64], n: usize, rank: usize, qraux: &[f64], y: &mut [f64]) {
    let ju = rank.min(n.saturating_sub(1));
    let mut qrw = qr.to_vec();
    for j in 0..ju {
        if qrw[j + j * n] != 0.0 || qraux[j] != 0.0 {
            let temp = qrw[j + j * n];
            qrw[j + j * n] = qraux[j];
            if qraux[j] != 0.0 {
                let t = -ddot(n - j, &qrw, j * n + j, y, j) / qrw[j + j * n];
                daxpy(n - j, t, &qrw, j * n + j, y, j);
            }
            qrw[j + j * n] = temp;
        }
    }
}

fn apply_q(qr: &[f64], n: usize, rank: usize, qraux: &[f64], y: &mut [f64]) {
    let ju = rank.min(n.saturating_sub(1));
    let mut qrw = qr.to_vec();
    for jj in 0..ju {
        let j = ju - jj - 1;
        if qraux[j] != 0.0 {
            let temp = qrw[j + j * n];
            qrw[j + j * n] = qraux[j];
            let t = -ddot(n - j, &qrw, j * n + j, y, j) / qrw[j + j * n];
            daxpy(n - j, t, &qrw, j * n + j, y, j);
            qrw[j + j * n] = temp;
        }
    }
}

/// Least-squares solve of the column-major `n × p` matrix `x` against
/// `y`, with R's `lm.fit` tolerance. `x` is consumed.
pub(crate) fn least_squares(mut x: Vec<f64>, n: usize, p: usize, y: &[f64], tol: f64) -> QrLs {
    let (rank, qraux, pivot) = dqrdc2(&mut x, n, p, tol);
    let mut qty = y.to_vec();
    apply_qty(&x, n, rank, &qraux, &mut qty);

    let mut coefficients = qty[..rank].to_vec();
    for jj in 0..rank {
        let j = rank - jj - 1;
        let rjj = x[j + j * n];
        if rjj != 0.0 {
            coefficients[j] /= rjj;
            for i in 0..j {
                coefficients[i] -= coefficients[j] * x[i + j * n];
            }
        }
    }
    coefficients.resize(p, 0.0);

    let mut residuals = vec![0.0; n];
    if rank < n {
        residuals[rank..n].copy_from_slice(&qty[rank..n]);
    }
    apply_q(&x, n, rank, &qraux, &mut residuals);

    QrLs {
        qr: x,
        pivot,
        rank,
        coefficients,
        residuals,
    }
}

/// Diagonal of `(X'X)^-1` for the first `rank` pivoted columns, in
/// pivoted order. The upper triangle of LINPACK's compact QR is the
/// Cholesky factor of `X'X`; if `Rinv = R^-1`, the inverse is
/// `Rinv * Rinv'`, so only the inverse's upper triangle is needed.
pub(crate) fn covariance_diag(qr: &[f64], n: usize, rank: usize) -> Vec<f64> {
    let mut inv = vec![0.0; rank * rank];
    for j in 0..rank {
        inv[j + j * rank] = 1.0 / qr[j + j * n];
        for i in (0..j).rev() {
            let mut sum = 0.0;
            for k in i + 1..=j {
                sum += qr[i + k * n] * inv[k + j * rank];
            }
            inv[i + j * rank] = -sum / qr[i + i * n];
        }
    }
    let mut diag = vec![0.0; rank];
    for (i, out) in diag.iter_mut().enumerate() {
        let mut sum = 0.0;
        for j in i..rank {
            sum += inv[i + j * rank] * inv[i + j * rank];
        }
        *out = sum;
    }
    diag
}
