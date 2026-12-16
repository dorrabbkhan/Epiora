//! Tolerance classes and the comparison rule E7 (spec §6.2), plus the
//! static validation registry (spec §4.3): every statistic the engine
//! can emit maps to the corpus fixtures that cover it. Every fixture
//! leaf is compared at one of these classes; the classes themselves
//! are the plan's fixed decision rule.

mod registry;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

/// How tightly an expected value must be matched (spec §6.2).
/// `ei7_display` (Epi Info 7 comparisons only, spec §6.4) and
/// `openepi_display` (OpenEpi comparisons only, v1.0 spec §9) are not
/// classes here — their tolerance is per-value (`0.5 × 10^−d`, `d` the
/// displayed decimals) and lives in `corpus::ei7`/`corpus::openepi`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub enum ToleranceClass {
    /// Directly computed values: 1e-9 relative.
    ClosedForm,
    /// Root-found values: 1e-6 relative.
    Iterative,
}

impl ToleranceClass {
    /// The plan's fixed tolerance for this class.
    pub fn tolerance(self) -> f64 {
        match self {
            Self::ClosedForm => 1e-9,
            Self::Iterative => 1e-6,
        }
    }

    /// Comparison rule E7 (spec §6.2): pass iff
    /// `|actual − expected| ≤ tol × |expected|`, or `|actual| ≤ tol`
    /// when `expected = 0`.
    pub fn passes(actual: f64, expected: f64, tol: f64) -> bool {
        if expected == 0.0 {
            actual.abs() <= tol
        } else {
            (actual - expected).abs() <= tol * expected.abs()
        }
    }
}

/// One registry row: the corpus fixtures covering a statistic.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Coverage {
    /// Family-prefixed dotted leaf path, `[]` for array positions —
    /// e.g. `two_by_two.odds_ratio.cmle`, `freq.categories[].percent`.
    pub statistic: &'static str,
    /// `dir/id` fixture names under `fixtures/`.
    pub fixtures: &'static [&'static str],
    /// The tolerance class the fixtures assign to the leaf.
    pub class: ToleranceClass,
}

const fn cov(
    statistic: &'static str,
    fixtures: &'static [&'static str],
    class: ToleranceClass,
) -> Coverage {
    Coverage {
        statistic,
        fixtures,
        class,
    }
}

/// The method/source label for a registry statistic (v1.0 Task 24,
/// spec §7.4): `calc.*` ids carry their calculator `OutputDef.method`
/// label; procedure statistics name the `fixtures/R/` script that
/// generates their covering fixtures — the same convention
/// `OutputDef.method` itself uses (`"fixtures/R/calc.R"`). The
/// validation report's JSON `method` field and the `/validation`
/// page's registry fallback (via `validationRegistry`) both name
/// this source.
pub fn method(statistic: &str) -> &'static str {
    if let Some(rest) = statistic.strip_prefix("calc.") {
        let id = rest.split('.').next().unwrap_or(rest);
        if let Some(od) = crate::calc::REGISTRY
            .iter()
            .find(|d| d.id == id)
            .and_then(|def| def.outputs.iter().find(|o| o.statistic == statistic))
        {
            return od.method;
        }
        return "fixtures/R/calc.R";
    }
    match statistic.split('.').next().unwrap_or(statistic) {
        "freq" => "fixtures/R/freq.R",
        "regress" | "logistic" => "fixtures/R/model.R",
        "means" => "fixtures/R/means.R",
        "rxc" => "fixtures/R/rxc.R",
        "stratified_two_by_two" => "fixtures/R/stratified.R",
        "two_by_two" => "fixtures/R/twobytwo.R",
        _ => "fixtures/R/calc.R",
    }
}

/// Whether `pattern` is a REGRESS/LOGISTIC coefficient-family row and
/// matches `concrete`'s whole final term. The term is always the last
/// component of `<family>.<stat>.<term>` and may itself contain dots or
/// brackets.
fn model_term_matches(pattern: &str, concrete: &str) -> bool {
    let mut parts = pattern.split('.');
    let (Some(family), Some(stat), Some("<term>"), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    if family != "regress" && family != "logistic" {
        return false;
    }
    let prefix_len = family.len() + 1 + stat.len() + 1;
    concrete
        .strip_prefix(&pattern[..prefix_len])
        .is_some_and(|term| !term.is_empty())
}

/// Whether registry statistic `pattern` matches the concrete emitted
/// statistic `concrete`. A segment of the form `<name>` is a wildcard
/// for exactly one non-empty path segment, except that a REGRESS
/// `<term>` wildcard consumes the whole remainder because the term is
/// the path's final component; every other segment must be
/// byte-identical, so existing registry rows keep their exact-match
/// meaning.
pub fn statistic_matches(pattern: &str, concrete: &str) -> bool {
    if model_term_matches(pattern, concrete) {
        return true;
    }
    let p: Vec<&str> = pattern.split('.').collect();
    let c: Vec<&str> = concrete.split('.').collect();
    p.len() == c.len()
        && p.iter().zip(&c).all(|(p, c)| {
            p == c || (p.starts_with('<') && p.ends_with('>') && p.len() > 2 && !c.is_empty())
        })
}

/// The registry row covering one concrete emitted statistic id.
/// Exact rows win over wildcard rows.
pub fn coverage_for_statistic(statistic: &str) -> Option<&'static Coverage> {
    REGISTRY
        .iter()
        .find(|c| c.statistic == statistic)
        .or_else(|| {
            REGISTRY
                .iter()
                .find(|c| statistic_matches(c.statistic, statistic))
        })
}

/// Every registry entry for `family` (the prefix before the first `.`).
pub fn coverage_for(family: &str) -> Vec<&'static Coverage> {
    REGISTRY
        .iter()
        .filter(|c| {
            c.statistic
                .strip_prefix(family)
                .is_some_and(|rest| rest.starts_with('.'))
        })
        .collect()
}

/// The leaf ids a serialized stats object emits (spec §4.3): numbers
/// and `{"undefined": …}` leaves; `[]` marks array positions. Strings
/// and booleans (labels, flags) are not statistics.
pub fn statistic_ids(v: &Value) -> Vec<String> {
    fn ids(v: &Value, path: &str, out: &mut BTreeSet<String>) {
        match v {
            Value::Object(m) if m.contains_key("undefined") => {
                out.insert(path.to_string());
            }
            Value::Object(m) => {
                for (k, c) in m {
                    let child = if path.is_empty() {
                        k.clone()
                    } else {
                        format!("{path}.{k}")
                    };
                    ids(c, &child, out);
                }
            }
            Value::Array(items) => {
                for c in items {
                    ids(c, &format!("{path}[]"), out);
                }
            }
            Value::Number(_) => {
                out.insert(path.to_string());
            }
            _ => {}
        }
    }
    let mut out = BTreeSet::new();
    ids(v, "", &mut out);
    out.into_iter().collect()
}

/// The validation registry (spec §4.3): one entry per statistic any
/// procedure can emit, listing the corpus fixtures that cover it.
/// Derived from the fixture trees — `tests/registry.rs` asserts that
/// every emitted statistic is registered and that every named fixture
/// exists and contains the leaf. The entries live in per-family
/// submodules under `validation/registry/` (`registry::ALL` flattens
/// them in registry order: freq, rxc, stratified_two_by_two,
/// two_by_two).
pub static REGISTRY: &[Coverage] = &registry::ALL;
