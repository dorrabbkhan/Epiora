//! `model_any` fuzz harness (v1.2 plan Task 6). Input bytes build a
//! small finite design directly: continuous and categorical terms,
//! interactions, optional weights/intercept, duplicate (exactly
//! collinear) terms and binary outcomes sometimes generated as a
//! threshold of the predictors (a separated logistic design). Every
//! engine outcome — success or a typed `EngineError` — returns
//! normally; the only panic is the shared no-null invariant when a
//! successful result serializes a statistically impossible null.

use crate::dataset::{Column, ColumnData, Dataset};
use crate::model::{ModelSpec, Term};
use crate::procedures::{logistic, regress, RunContext};
use arbitrary::{Arbitrary, Result, Unstructured};
use serde::Serialize;
use serde_json::Value as Json;

const MAX_MODEL_ROWS: usize = 32;

fn ctx() -> RunContext {
    RunContext {
        timestamp: "fuzz".into(),
        project: None,
        working_view: None,
    }
}

#[allow(clippy::panic)]
fn assert_no_null(value: &Json, path: &str) {
    match value {
        Json::Null => panic!("{path}: null in serialized output"),
        Json::Array(items) => {
            for (i, item) in items.iter().enumerate() {
                assert_no_null(item, &format!("{path}[{i}]"));
            }
        }
        Json::Object(map) => {
            for (key, item) in map {
                assert_no_null(item, &format!("{path}.{key}"));
            }
        }
        _ => {}
    }
}

fn check_result(result: &impl Serialize) {
    if let Ok(json) = serde_json::to_value(result) {
        assert_no_null(&json, "result");
    }
}

struct FuzzRow {
    y: i8,
    x: i8,
    z: i8,
    weight: u8,
    category: u8,
    missing: u8,
}

impl<'a> Arbitrary<'a> for FuzzRow {
    fn arbitrary(u: &mut Unstructured<'a>) -> Result<Self> {
        Ok(Self {
            y: u.arbitrary()?,
            x: u.arbitrary()?,
            z: u.arbitrary()?,
            weight: u.arbitrary()?,
            category: u.arbitrary()?,
            missing: u.arbitrary()?,
        })
    }
}

struct FuzzModel {
    rows: Vec<FuzzRow>,
    logistic: bool,
    duplicate_x: bool,
    categorical: bool,
    interaction: bool,
    no_intercept: bool,
    use_weight: bool,
    bad_weight: bool,
    unknown_term: bool,
    outcome_mode: u8,
    conf_tag: u8,
}

impl<'a> Arbitrary<'a> for FuzzModel {
    fn arbitrary(u: &mut Unstructured<'a>) -> Result<Self> {
        Ok(Self {
            rows: u.arbitrary()?,
            logistic: u.arbitrary()?,
            duplicate_x: u.arbitrary()?,
            categorical: u.arbitrary()?,
            interaction: u.arbitrary()?,
            no_intercept: u.arbitrary()?,
            use_weight: u.arbitrary()?,
            bad_weight: u.arbitrary()?,
            unknown_term: u.arbitrary()?,
            outcome_mode: u.arbitrary()?,
            conf_tag: u.arbitrary()?,
        })
    }
}

fn confidence(tag: u8) -> f64 {
    match tag % 8 {
        0 => 0.90,
        1 => 0.95,
        2 => 0.99,
        3 => 0.50,
        4 => 1.0,
        5 => 0.0,
        6 => -0.1,
        _ => f64::NAN,
    }
}

/// Builds fixed-name finite columns. The byte-driven missing masks
/// exercise listwise deletion; values stay small so libFuzzer spends
/// its time in model logic rather than floating-point overflow noise.
fn build_dataset(input: &FuzzModel) -> std::result::Result<Dataset, crate::EngineError> {
    let rows: Vec<&FuzzRow> = input.rows.iter().take(MAX_MODEL_ROWS).collect();
    let mut y = Vec::with_capacity(rows.len());
    let mut x = Vec::with_capacity(rows.len());
    let mut z = Vec::with_capacity(rows.len());
    let mut w = Vec::with_capacity(rows.len());
    let mut cat = Vec::with_capacity(rows.len());
    for row in rows {
        let xv = f64::from(row.x) / 7.0;
        let zv = f64::from(row.z) / 11.0;
        let outcome = match input.outcome_mode % 4 {
            // Continuous-ish outcome for REGRESS; invalid multi-level
            // input for LOGISTIC (a typed unsupported-outcome error).
            0 => i64::from(row.y),
            // Ordinary 0/1 coding.
            1 => i64::from(row.y & 1),
            // A threshold of the predictors: when it is nondegenerate,
            // x/z perfectly separate the logistic outcome.
            2 => i64::from((xv + zv) >= 0.0),
            // Epi Info's accepted numeric 1/2 coding.
            _ => i64::from(if row.y & 1 == 0 { 1 } else { 2 }),
        };
        y.push(if row.missing & 1 == 0 {
            Some(outcome)
        } else {
            None
        });
        x.push(if row.missing & 2 == 0 { Some(xv) } else { None });
        z.push(if row.missing & 4 == 0 { Some(zv) } else { None });
        let weight = if input.bad_weight && row.weight % 3 == 0 {
            -f64::from(row.weight % 5)
        } else {
            f64::from(row.weight % 9 + 1) / 2.0
        };
        w.push(if row.missing & 8 == 0 {
            Some(weight)
        } else {
            None
        });
        let label = match row.category % 3 {
            0 => "a",
            1 => "b",
            _ => "c",
        };
        cat.push(if row.missing & 16 == 0 {
            Some(label.to_string())
        } else {
            None
        });
    }
    Dataset::new(
        "model-fuzz",
        1,
        vec![
            Column {
                name: "y".to_string(),
                data: ColumnData::Integer(y),
            },
            Column {
                name: "x".to_string(),
                data: ColumnData::Real(x),
            },
            Column {
                name: "z".to_string(),
                data: ColumnData::Real(z),
            },
            Column {
                name: "w".to_string(),
                data: ColumnData::Real(w),
            },
            Column {
                name: "cat".to_string(),
                data: ColumnData::Text(cat),
            },
        ],
    )
}

fn spec(input: &FuzzModel) -> ModelSpec {
    let x_term = Term::Var("x".to_string());
    let z_term = Term::Var(if input.categorical { "(cat)" } else { "z" }.to_string());
    let mut terms = vec![x_term.clone()];
    if input.duplicate_x {
        // Exact repetition is a singular design: the second x column
        // is linearly dependent on the first by construction.
        terms.push(x_term.clone());
    } else {
        terms.push(z_term.clone());
    }
    if input.interaction {
        terms.push(Term::Interaction(vec![x_term, z_term]));
    }
    if input.unknown_term {
        terms.push(Term::Var("__fuzz_unknown".to_string()));
    }
    ModelSpec {
        dependent: "y".to_string(),
        terms,
        weight: input.use_weight.then(|| "w".to_string()),
        intercept: !input.no_intercept,
        conf: confidence(input.conf_tag),
    }
}

/// Arbitrary REGRESS/LOGISTIC designs. `Ok` results are checked for
/// the no-null invariant; typed errors are the expected outcome for
/// unknown variables, bad weights, invalid outcomes, rank deficiency,
/// separation, non-convergence and too few complete cases.
pub fn model_any(data: &[u8]) {
    let mut u = Unstructured::new(data);
    let Ok(input) = FuzzModel::arbitrary(&mut u) else {
        return;
    };
    let Ok(ds) = build_dataset(&input) else {
        return;
    };
    let spec = spec(&input);
    if input.logistic {
        if let Ok(out) = logistic::run(&ds, &spec, &ctx()) {
            check_result(&out.result);
        }
    } else if let Ok(out) = regress::run(&ds, &spec, &ctx()) {
        check_result(&out.result);
    }
}
