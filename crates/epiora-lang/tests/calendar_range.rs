//! Task 24's calendar-range contract: no year, day count or epoch
//! second can panic the civil-calendar arithmetic; values outside the
//! .NET `DateTime` year range are missing, while the boundary dates
//! round-trip exactly.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_lang::{eval_column, parse_expr, EvalEnv, Recipe};

fn one_row() -> Dataset {
    Dataset::new(
        "t",
        1,
        vec![Column {
            name: "x".into(),
            data: ColumnData::Integer(vec![Some(0)]),
        }],
    )
    .expect("dataset builds")
}

fn eval(source: &str, ds: &Dataset) -> ColumnData {
    let expr = parse_expr(source).unwrap_or_else(|e| panic!("{source}: {e}"));
    eval_column(&expr, ds, &EvalEnv::default()).unwrap_or_else(|e| panic!("{source}: {e}"))
}

fn assert_all_missing(col: ColumnData, len: usize, source: &str) {
    let missing = match &col {
        ColumnData::Integer(v) => v.iter().all(Option::is_none),
        ColumnData::Real(v) => v.iter().all(Option::is_none),
        ColumnData::Text(v) => v.iter().all(Option::is_none),
        ColumnData::Boolean(v) => v.iter().all(Option::is_none),
        ColumnData::Date(v) => v.iter().all(Option::is_none),
        ColumnData::Time(v) => v.iter().all(Option::is_none),
        ColumnData::DateTime(v) => v.iter().all(Option::is_none),
    };
    assert!(missing, "{source} yielded present values: {col:?}");
    assert_eq!(col.len(), len, "{source} row count");
}

#[test]
fn extreme_year_date_is_missing_not_panic() {
    let ds = one_row();
    for source in [
        "NUMTODATE(0 - 2147483648, 1, 1)",
        "NUMTODATE(-1, 1, 1)",
        "NUMTODATE(10000, 1, 1)",
        "NUMTODATE(2147483647, 1, 1)",
        "1/1/0000",
    ] {
        assert_all_missing(eval(source, &ds), 1, source);
    }
}

#[test]
fn extreme_day_counts_do_not_panic() {
    let ds = Dataset::new(
        "t",
        1,
        vec![
            Column {
                name: "d".into(),
                data: ColumnData::Date(vec![Some(i32::MIN), Some(i32::MAX), None, None]),
            },
            Column {
                name: "dt".into(),
                data: ColumnData::DateTime(vec![None, None, Some(i64::MIN), Some(i64::MAX)]),
            },
        ],
    )
    .expect("dataset builds");
    for column in ["d", "dt"] {
        for function in ["YEAR", "MONTH", "DAY", "EPIWEEK"] {
            let source = format!("{function}({column})");
            assert_all_missing(eval(&source, &ds), 4, &source);
        }
    }
}

#[test]
fn boundary_years_round_trip() {
    let ds = one_row();
    for (source, days, y, m, d) in [
        ("1/1/0001", -719_162, 1, 1, 1),
        ("12/31/9999", 2_932_896, 9999, 12, 31),
    ] {
        let expr = parse_expr(source).unwrap_or_else(|e| panic!("{source}: {e}"));
        let printed = expr.to_string();
        let reparsed = parse_expr(&printed).unwrap_or_else(|e| panic!("{printed}: {e}"));
        assert_eq!(reparsed, expr, "{source} print/parse round-trip");
        match eval_column(&expr, &ds, &EvalEnv::default()).expect("date literal evaluates") {
            ColumnData::Date(v) => assert_eq!(v[0], Some(days), "{source}"),
            other => panic!("{source} yielded {other:?}"),
        }
        for (function, want) in [("YEAR", y), ("MONTH", m), ("DAY", d)] {
            let part = format!("{function}({source})");
            match eval(&part, &ds) {
                ColumnData::Integer(v) => assert_eq!(v[0], Some(i64::from(want)), "{part}"),
                other => panic!("{part} yielded {other:?}"),
            }
        }
        let epiweek = format!("EPIWEEK({source})");
        assert_all_missing(eval(&epiweek, &ds), 1, &epiweek);
    }
}

#[test]
fn fuzz_crash_input_regression() {
    let input = include_str!("../fuzz/regressions/recipe_text_any/calendar-overflow");
    let err = Recipe::parse(input).expect_err("out-of-range AS-OF year is rejected, not a panic");
    assert_eq!(err.code(), "recipe_replay_mismatch");
}
