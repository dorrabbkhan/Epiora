//! `regress` registry entries (v1.2 Task 4). Coefficient-family
//! paths carry the `<term>` wildcard: a model may use any Epiora
//! variable name, so the registry row is a pattern and receipt
//! assembly matches it to the concrete emitted term. Registry rows use
//! the spec §5.3 `closed_form` default; corpus comparison still applies
//! each fixture leaf's own committed class, including the
//! owner-reviewed `iterative` class of `regress_ill_conditioned`.

use crate::validation::{cov, Coverage, ToleranceClass};

const POPULATED: &[&str] = &[
    "model/regress_categorical",
    "model/regress_continuous",
    "model/regress_exact_collinearity",
    "model/regress_ill_conditioned",
    "model/regress_interaction",
    "model/regress_missing",
    "model/regress_no_intercept",
    "model/regress_weights",
];

macro_rules! entries {
    ($($id:literal),+ $(,)?) => {
        &[$(cov($id, POPULATED, ToleranceClass::ClosedForm)),+]
    };
}

pub(super) static ENTRIES: &[Coverage] = entries! {
    "regress.coef.<term>",
    "regress.se.<term>",
    "regress.t.<term>",
    "regress.p.<term>",
    "regress.ci_lower.<term>",
    "regress.ci_upper.<term>",
    "regress.r_squared",
    "regress.anova.regression.df",
    "regress.anova.regression.ss",
    "regress.anova.regression.ms",
    "regress.anova.residual.df",
    "regress.anova.residual.ss",
    "regress.anova.residual.ms",
    "regress.anova.total.df",
    "regress.anova.total.ss",
    "regress.anova.total.ms",
    "regress.f",
    "regress.f_p",
};
