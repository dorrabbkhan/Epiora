//! Regression tests for LOGISTIC dependent-column value types. Temporal
//! outcomes are outside the owner-approved Boolean/numeric outcome
//! contract; temporal predictors and REGRESS temporal outcomes keep the
//! shared design builder's existing behaviour.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::model::{ModelSpec, Term};
use epiora_core::procedures::{logistic as logistic_proc, regress, RunContext};

fn ctx() -> RunContext {
    RunContext {
        timestamp: "2026-10-30T12:00:00Z".to_string(),
        project: None,
        working_view: None,
    }
}

fn dataset(y: ColumnData, x: ColumnData) -> Dataset {
    Dataset::new(
        "logistic_outcome_types",
        1,
        vec![
            Column {
                name: "y".to_string(),
                data: y,
            },
            Column {
                name: "x".to_string(),
                data: x,
            },
        ],
    )
    .expect("dataset")
}

fn spec() -> ModelSpec {
    ModelSpec {
        dependent: "y".to_string(),
        terms: vec![Term::Var("x".to_string())],
        weight: None,
        intercept: true,
        conf: 0.95,
    }
}

fn real_x() -> ColumnData {
    ColumnData::Real(
        [-2.0, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0]
            .iter()
            .map(|v| Some(*v))
            .collect(),
    )
}

#[test]
fn temporal_outcome_is_typed_error() {
    let zero_one = [0, 1, 0, 1, 1, 0, 1, 0];
    let one_two = [1, 2, 1, 2, 2, 1, 2, 1];
    let cases = [
        (
            "date",
            ColumnData::Date(zero_one.iter().map(|v| Some(*v)).collect()),
        ),
        (
            "time",
            ColumnData::Time(one_two.iter().map(|v| Some(*v)).collect()),
        ),
        (
            "date_time",
            ColumnData::DateTime(zero_one.iter().map(|v| Some(i64::from(*v))).collect()),
        ),
    ];
    for (name, y) in cases {
        let ds = dataset(y, real_x());
        let err = logistic_proc::run(&ds, &spec(), &ctx()).expect_err(name);
        assert_eq!(err.code(), "model_unsupported_option", "{name}");
    }
}

#[test]
fn temporal_predictor_still_fits() {
    let y = ColumnData::Integer([0, 1, 0, 1, 1, 0, 1, 0].iter().map(|v| Some(*v)).collect());
    let x = ColumnData::Date([0, 4, 1, 5, 2, 6, 3, 7].iter().map(|v| Some(*v)).collect());
    let ds = dataset(y, x);
    logistic_proc::run(&ds, &spec(), &ctx()).expect("date predictor fits");
}

#[test]
fn regress_date_outcome_keeps_fitting() {
    let y = ColumnData::Date([0, 1, 0, 1, 1, 0, 1, 0].iter().map(|v| Some(*v)).collect());
    let ds = dataset(y, real_x());
    regress::run(&ds, &spec(), &ctx()).expect("regress date outcome keeps fitting");
}
