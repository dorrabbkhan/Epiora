//! `logistic` registry entries (v1.2 Task 5). Coefficient-family
//! paths carry the `<term>` wildcard because model term names are user
//! data. Every row is spec §5.3's `iterative` class; empty-results
//! corpus error cases are deliberately not covering fixtures.

use crate::validation::{cov, Coverage, ToleranceClass};

const POPULATED: &[&str] = &[
    "model/logistic_categorical",
    "model/logistic_complete_separation",
    "model/logistic_continuous",
    "model/logistic_exact_collinearity",
    "model/logistic_interaction",
    "model/logistic_missing",
    "model/logistic_no_intercept",
    "model/logistic_one_two",
    "model/logistic_quasi_separation",
    "model/logistic_yes_no",
];

macro_rules! entries {
    ($($id:literal),+ $(,)?) => {
        &[$(cov($id, POPULATED, ToleranceClass::Iterative)),+]
    };
}

pub(super) static ENTRIES: &[Coverage] = entries! {
    "logistic.coef.<term>",
    "logistic.or.<term>",
    "logistic.or_ci_lower.<term>",
    "logistic.or_ci_upper.<term>",
    "logistic.se.<term>",
    "logistic.z.<term>",
    "logistic.p.<term>",
    "logistic.iterations",
    "logistic.neg2ll",
    "logistic.lr.stat",
    "logistic.lr.df",
    "logistic.lr.p",
    "logistic.score.stat",
    "logistic.score.df",
    "logistic.score.p",
    "logistic.n_used",
};
