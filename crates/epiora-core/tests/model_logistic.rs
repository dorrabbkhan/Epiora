//! v1.2 Task 5 — unconditional logistic regression against the
//! R-generated `fixtures/model` corpus. These tests run without the
//! `corpus` feature so the task's exact `cargo test -p epiora-core
//! --test model_logistic` command exercises them.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::model::{design, logistic, ModelSpec, Term};
use epiora_core::procedures::{logistic as logistic_proc, RunContext};
use epiora_core::validation::ToleranceClass;
use epiora_core::EngineError;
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

fn fixture(case: &str) -> (Dataset, ModelSpec, Value) {
    let path = fixtures_root().join(format!("model/{case}.json"));
    let fixture: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
            .expect("parse fixture");
    assert_eq!(fixture["spec"]["kind"].as_str(), Some("logistic"));
    (load_dataset(&dataset_id(&fixture)), spec(&fixture), fixture)
}

fn actual_leaf<'a>(actual: &'a Value, path: &str) -> &'a Value {
    let rest = path.strip_prefix("logistic.").expect("logistic path");
    for family in ["or_ci_lower", "or_ci_upper", "coef", "se", "z", "p", "or"] {
        if let Some(term) = rest.strip_prefix(&format!("{family}.")) {
            return &actual[family][term];
        }
    }
    if rest == "iterations" || rest == "neg2ll" || rest == "n_used" {
        return &actual[rest];
    }
    let mut node = actual;
    for seg in rest.split('.') {
        node = &node[seg];
    }
    node
}

fn compare_case(case: &str) {
    let (ds, spec, fixture) = fixture(case);
    let results = fixture["results"].as_object().expect("results object");
    if results.is_empty() {
        let err = design(&ds, &spec)
            .and_then(|d| logistic(&d, spec.conf))
            .expect_err("empty-results corpus case is a typed error");
        let call = fixture["r"]["call"].as_str().expect("r call");
        let expected = if call.contains("model_not_converged") {
            "model_not_converged"
        } else if call.contains("model_too_few_cases") {
            "model_too_few_cases"
        } else {
            panic!("empty-results case names no typed error")
        };
        assert_eq!(err.code(), expected);
        return;
    }

    let design = design(&ds, &spec).expect("design");
    let fit = logistic(&design, spec.conf).expect("logistic fit");
    let actual = serde_json::to_value(&fit).expect("serialize fit");
    let classes = fixture["class"].as_object().expect("class object");
    let mut failures = Vec::new();
    for (path, expected) in results {
        let actual_leaf = actual_leaf(&actual, path);
        assert_eq!(classes[path].as_str(), Some("iterative"));
        let tol = ToleranceClass::Iterative.tolerance();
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
            failures.push(format!("{path}: expected {expected}, actual {actual_leaf}"));
        }
    }
    assert!(failures.is_empty(), "{case}:\n{}", failures.join("\n"));
}

fn fit_case(case: &str) -> epiora_core::model::LogisticResult {
    let (ds, spec, _) = fixture(case);
    let design = design(&ds, &spec).expect("design");
    logistic(&design, spec.conf).expect("logistic fit")
}

#[test]
fn logistic_matches_r_corpus() {
    let mut paths: Vec<_> = std::fs::read_dir(fixtures_root().join("model"))
        .expect("fixtures/model")
        .map(|e| e.expect("dir entry").path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("logistic_") && n.ends_with(".json"))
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
fn complete_separation_is_undefined_not_number() {
    let (ds, spec, _) = fixture("logistic_complete_separation");
    let output = logistic_proc::run(&ds, &spec, &ctx()).expect("separated fit is a result");
    assert!(output.result.coef.values().all(|e| e.value().is_none()));
    let actual = serde_json::to_value(&output.result).expect("serialize result");
    for family in ["coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p"] {
        assert_eq!(
            actual[family]["x"]["undefined"].as_str(),
            Some("separation")
        );
    }
    assert!(output.result.neg2ll.value().is_some());
    assert!(output
        .notes
        .iter()
        .any(|note| note.code == "model_separation"));
}

#[test]
fn quasi_separation_is_undefined_not_number() {
    let fit = fit_case("logistic_quasi_separation");
    let actual = serde_json::to_value(&fit).expect("serialize result");
    assert_eq!(
        actual["coef"]["x"]["undefined"].as_str(),
        Some("separation")
    );
    assert!(actual["neg2ll"].is_number());
    assert!(actual["lr"]["stat"].is_number());
}

#[test]
fn non_convergence_is_typed_error() {
    let (ds, spec, _) = fixture("logistic_nonconvergence");
    let err = logistic_proc::run(&ds, &spec, &ctx()).expect_err("non-convergence");
    assert_eq!(err.code(), "model_not_converged");
    assert!(matches!(
        err,
        EngineError::ModelNotConverged { iterations: 15 }
    ));
}

#[test]
fn yes_no_and_one_two_outcomes_code_as_epi_info() {
    compare_case("logistic_yes_no");
    compare_case("logistic_one_two");
    let yes_no = fit_case("logistic_yes_no");
    let one_two = fit_case("logistic_one_two");
    assert_eq!(yes_no.coef["x"], one_two.coef["x"]);
    assert_eq!(yes_no.n_used, one_two.n_used);
}

#[test]
fn three_level_outcome_is_typed_error() {
    let ds = Dataset::new(
        "three_level_outcome",
        1,
        vec![
            Column {
                name: "y".to_string(),
                data: ColumnData::Integer(
                    [0, 1, 2, 0, 1, 2, 0, 1].iter().map(|v| Some(*v)).collect(),
                ),
            },
            Column {
                name: "x".to_string(),
                data: ColumnData::Real(
                    [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
                        .iter()
                        .map(|v| Some(*v))
                        .collect(),
                ),
            },
        ],
    )
    .expect("dataset");
    let spec = ModelSpec {
        dependent: "y".to_string(),
        terms: vec![Term::Var("x".to_string())],
        weight: None,
        intercept: true,
        conf: 0.95,
    };
    let err = logistic_proc::run(&ds, &spec, &ctx()).expect_err("three-level outcome");
    assert_eq!(err.code(), "model_unsupported_option");
}

#[test]
fn odds_ratio_is_exp_coef_bit_exact() {
    let fit = fit_case("logistic_continuous");
    for (term, coef) in &fit.coef {
        let beta = coef.value().expect("converged coefficient");
        let or = fit.or[term].value().expect("converged odds ratio");
        assert_eq!(or.to_bits(), libm::exp(beta).to_bits(), "{term}");
    }
}
