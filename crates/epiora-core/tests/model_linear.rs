//! v1.2 Task 4 — design matrix and linear regression against the
//! R-generated `fixtures/model` corpus. These tests run without the
//! `corpus` feature so the task's exact `cargo test -p epiora-core
//! --test model_linear` command exercises them.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::explain::explain_procedure;
use epiora_core::model::{design, linear, ModelSpec, Term};
use epiora_core::procedures::{regress, RunContext};
use epiora_core::validation::{ToleranceClass, REGISTRY};
use serde_json::Value;
use std::path::{Path, PathBuf};

fn fixtures_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

fn ctx() -> RunContext {
    RunContext {
        timestamp: "2026-10-30T12:00:00Z".to_string(),
        project: None,
        working_view: None,
    }
}

fn load_dataset(id: &str) -> Dataset {
    let path = fixtures_root().join(format!("data/{id}.dataset.json"));
    let raw: Value = serde_json::from_str(&std::fs::read_to_string(&path).expect("read dataset"))
        .expect("parse dataset");
    let columns = raw["columns"]
        .as_array()
        .expect("columns")
        .iter()
        .map(|c| {
            let values = c["values"].as_array().expect("values");
            let data = match c["type"].as_str().expect("type") {
                "integer" => ColumnData::Integer(
                    values
                        .iter()
                        .map(|v| if v.is_null() { None } else { v.as_i64() })
                        .collect(),
                ),
                "real" => ColumnData::Real(
                    values
                        .iter()
                        .map(|v| if v.is_null() { None } else { v.as_f64() })
                        .collect(),
                ),
                "text" => ColumnData::Text(
                    values
                        .iter()
                        .map(|v| {
                            if v.is_null() {
                                None
                            } else {
                                v.as_str().map(str::to_string)
                            }
                        })
                        .collect(),
                ),
                "boolean" => ColumnData::Boolean(
                    values
                        .iter()
                        .map(|v| if v.is_null() { None } else { v.as_bool() })
                        .collect(),
                ),
                other => panic!("test loader does not need type {other}"),
            };
            Column {
                name: c["name"].as_str().expect("name").to_string(),
                data,
            }
        })
        .collect();
    Dataset::new(
        raw["id"].as_str().expect("id").to_string(),
        raw["version"].as_u64().expect("version"),
        columns,
    )
    .expect("dataset")
}

fn parse_term(text: &str) -> Term {
    let factors: Vec<&str> = text.split('*').collect();
    if factors.len() == 1 {
        Term::Var(text.to_string())
    } else {
        Term::Interaction(
            factors
                .into_iter()
                .map(|factor| Term::Var(factor.to_string()))
                .collect(),
        )
    }
}

fn spec(fixture: &Value) -> ModelSpec {
    let s = &fixture["spec"];
    ModelSpec {
        dependent: s["dependent"].as_str().expect("dependent").to_string(),
        terms: s["terms"]
            .as_array()
            .expect("terms")
            .iter()
            .map(|t| parse_term(t.as_str().expect("term")))
            .collect(),
        weight: s["weight"].as_str().map(str::to_string),
        intercept: s["intercept"].as_bool().expect("intercept"),
        conf: s["conf"].as_f64().expect("conf"),
    }
}

fn dataset_id(fixture: &Value) -> String {
    let data = fixture["data"].as_str().expect("data");
    data.strip_prefix("fixtures/data/")
        .and_then(|s| s.strip_suffix(".dataset.json"))
        .expect("model data path")
        .to_string()
}

fn actual_leaf<'a>(actual: &'a Value, path: &str) -> &'a Value {
    let rest = path.strip_prefix("regress.").expect("regress path");
    for family in ["ci_lower", "ci_upper", "coef", "se", "t", "p"] {
        if let Some(term) = rest.strip_prefix(&format!("{family}.")) {
            return &actual[family][term];
        }
    }
    if rest == "r_squared" || rest == "f" || rest == "f_p" {
        return &actual[rest];
    }
    let mut node = actual;
    for seg in rest.split('.') {
        node = &node[seg];
    }
    node
}

fn compare_case(case: &str) {
    let path = fixtures_root().join(format!("model/{case}.json"));
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    assert_eq!(fixture["spec"]["kind"].as_str(), Some("regress"));
    let ds = load_dataset(&dataset_id(&fixture));
    let spec = spec(&fixture);
    let results = fixture["results"].as_object().expect("results object");
    if results.is_empty() {
        let err = design(&ds, &spec)
            .and_then(|d| linear(&d, spec.conf))
            .expect_err("empty-results corpus case is a typed error");
        assert_eq!(err.code(), "model_too_few_cases");
        return;
    }

    let design = design(&ds, &spec).expect("design");
    let fit = linear(&design, spec.conf).expect("linear fit");
    let actual = serde_json::to_value(&fit).expect("serialize fit");
    let classes = fixture["class"].as_object().expect("class object");
    let mut failures = Vec::new();
    for (path, expected) in results {
        let actual_leaf = actual_leaf(&actual, path);
        let class = classes[path].as_str().expect("class");
        let tol = match class {
            "closed_form" => ToleranceClass::ClosedForm.tolerance(),
            "iterative" => ToleranceClass::Iterative.tolerance(),
            other => panic!("unknown tolerance class {other}"),
        };
        let ok = match expected {
            Value::Number(n) => actual_leaf
                .as_f64()
                .is_some_and(|a| ToleranceClass::passes(a, n.as_f64().expect("f64"), tol)),
            Value::Object(m) if m.contains_key("undefined") => {
                actual_leaf.get("undefined") == Some(&m["undefined"])
            }
            other => panic!("bad model expected leaf {other}"),
        };
        if !ok {
            failures.push(format!(
                "{path}: expected {expected}, actual {actual_leaf}, class {class}"
            ));
        }
    }
    assert!(failures.is_empty(), "{case}:\n{}", failures.join("\n"));
}

#[test]
fn linear_matches_r_corpus() {
    let mut paths: Vec<_> = std::fs::read_dir(fixtures_root().join("model"))
        .expect("fixtures/model")
        .map(|e| e.expect("dir entry").path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("regress_") && n.ends_with(".json"))
        })
        .collect();
    paths.sort();
    assert!(!paths.is_empty());
    for path in paths {
        let case = path
            .file_stem()
            .expect("stem")
            .to_string_lossy()
            .to_string();
        compare_case(&case);
    }
}

#[test]
fn collinear_term_is_dropped_with_note() {
    let path = fixtures_root().join("model/regress_exact_collinearity.json");
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    let ds = load_dataset(&dataset_id(&fixture));
    let spec = spec(&fixture);
    let output = regress::run(&ds, &spec, &ctx()).expect("regress procedure");
    assert!(output.result.dropped.iter().any(|name| name == "x_copy"));
    assert!(output
        .notes
        .iter()
        .any(|note| note.code == "model_rank_deficient"));
    let actual = serde_json::to_value(&output.result).expect("serialize result");
    assert_eq!(
        actual["coef"]["x_copy"]["undefined"].as_str(),
        Some("aliased")
    );
}

#[test]
fn too_few_cases_is_typed_error() {
    let path = fixtures_root().join("model/regress_too_few.json");
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    let ds = load_dataset(&dataset_id(&fixture));
    let spec = spec(&fixture);
    let err = regress::run(&ds, &spec, &ctx()).expect_err("too few cases");
    assert_eq!(err.code(), "model_too_few_cases");
}

#[test]
fn regress_statistics_are_registered_for_arbitrary_terms() {
    let path = fixtures_root().join("model/regress_continuous.json");
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    let ds = load_dataset(&dataset_id(&fixture));
    let spec = spec(&fixture);
    let output = regress::run(&ds, &spec, &ctx()).expect("regress procedure");
    for statistic in [
        "regress.coef.x1",
        "regress.se.x1",
        "regress.t.x1",
        "regress.p.x1",
        "regress.ci_lower.x1",
        "regress.ci_upper.x1",
        "regress.r_squared",
        "regress.anova.regression.df",
        "regress.anova.residual.ss",
        "regress.anova.total.ms",
        "regress.f",
        "regress.f_p",
    ] {
        assert!(
            output
                .receipt
                .validation
                .iter()
                .any(|entry| entry.statistic == statistic),
            "{statistic} missing from receipt validation"
        );
    }
}

#[test]
fn weights_match_r_wls() {
    compare_case("regress_weights");
}

#[test]
fn no_intercept_matches_r() {
    compare_case("regress_no_intercept");
}

fn column(name: &str, data: ColumnData) -> Column {
    Column {
        name: name.to_string(),
        data,
    }
}

fn reals(values: &[f64]) -> ColumnData {
    ColumnData::Real(values.iter().map(|v| Some(*v)).collect())
}

fn booleans(values: &[bool]) -> ColumnData {
    ColumnData::Boolean(values.iter().map(|v| Some(*v)).collect())
}

fn texts(values: &[&str]) -> ColumnData {
    ColumnData::Text(values.iter().map(|v| Some((*v).to_string())).collect())
}

fn simple_spec(terms: Vec<Term>) -> ModelSpec {
    ModelSpec {
        dependent: "y".to_string(),
        terms,
        weight: None,
        intercept: true,
        conf: 0.95,
    }
}

fn term_case(levels: ColumnData, term: &str, expected_name: &str) {
    let ds = Dataset::new(
        "term_levels",
        1,
        vec![
            column("y", reals(&[1.0, 2.0, 1.5, 2.5])),
            column("x", levels),
        ],
    )
    .expect("dataset");
    let spec = simple_spec(vec![Term::Var(term.to_string())]);
    let output = regress::run(&ds, &spec, &ctx()).expect("regress procedure");
    assert!(
        output.result.coef.contains_key(expected_name),
        "result does not contain coefficient term {expected_name}"
    );
    let options = serde_json::to_value(&spec).expect("spec serializes");
    for family in ["coef", "se", "t", "p", "ci_lower", "ci_upper"] {
        let statistic = format!("regress.{family}.{expected_name}");
        assert!(
            output
                .receipt
                .validation
                .iter()
                .any(|entry| entry.statistic == statistic),
            "{statistic} missing from receipt validation"
        );
        let explanation = explain_procedure(&ds, "regress", &options, &statistic)
            .expect("term statistic explains");
        assert_eq!(explanation.statistic, statistic);
    }
}

#[test]
fn term_with_dot_in_level_validates_and_explains() {
    term_case(reals(&[0.5, 1.5, 0.5, 1.5]), "(x)", "x=1.5");
}

#[test]
fn term_with_brackets_in_level_validates_and_explains() {
    term_case(texts(&["[0]", "[1]", "[0]", "[1]"]), "x", "x=[1]");
}

#[test]
fn boolean_dependent_codes_true_as_one() {
    let ds = Dataset::new(
        "boolean_outcome",
        1,
        vec![
            column("y", booleans(&[true, false, true, false, true, false])),
            column("x", reals(&[0.0, 1.0, 2.0, 3.0, 4.0, 5.0])),
        ],
    )
    .expect("dataset");
    let spec = simple_spec(vec![Term::Var("x".to_string())]);
    let design = design(&ds, &spec).expect("boolean dependent is accepted");
    assert_eq!(design.y, vec![1.0, 0.0, 1.0, 0.0, 1.0, 0.0]);
}

#[test]
fn regress_registry_rows_and_receipts_are_closed_form() {
    assert!(
        REGISTRY
            .iter()
            .filter(|coverage| coverage.statistic.starts_with("regress."))
            .all(|coverage| coverage.class == ToleranceClass::ClosedForm),
        "every REGRESS registry row is closed_form"
    );

    let path = fixtures_root().join("model/regress_continuous.json");
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    let ds = load_dataset(&dataset_id(&fixture));
    let spec = spec(&fixture);
    let output = regress::run(&ds, &spec, &ctx()).expect("regress procedure");
    let entry = output
        .receipt
        .validation
        .iter()
        .find(|entry| entry.statistic == "regress.coef.x1")
        .expect("coef.x1 validation entry");
    assert_eq!(entry.tolerance_class, ToleranceClass::ClosedForm);
    assert_eq!(entry.tolerance, ToleranceClass::ClosedForm.tolerance());
}
