//! v1.2 Task 8 — regression explain content, model assumption notes
//! and the REGRESS/LOGISTIC R export path. These tests run without the
//! `corpus` feature so `cargo test -p epiora-core --test export_model`
//! exercises the task's contract directly.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::explain::explain_procedure;
use epiora_core::export::{export_r, r_model};
use epiora_core::model::{ModelSpec, Term};
use epiora_core::procedures::{logistic as logistic_proc, RunContext};
use epiora_core::stats::Estimate;
use epiora_core::validation::ToleranceClass;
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
    fixture["data"]
        .as_str()
        .and_then(|p| {
            p.strip_prefix("fixtures/data/")
                .and_then(|s| s.strip_suffix(".dataset.json"))
        })
        .expect("model data path")
        .to_string()
}

fn model_cases() -> Vec<(String, Dataset, ModelSpec, Value)> {
    let mut paths: Vec<_> = std::fs::read_dir(fixtures_root().join("model"))
        .expect("fixtures/model")
        .map(|e| e.expect("dir entry").path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    paths.sort();
    paths
        .into_iter()
        .map(|path| {
            let fixture: Value =
                serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
                    .expect("parse fixture");
            let case = path
                .file_stem()
                .expect("stem")
                .to_string_lossy()
                .to_string();
            let ds = load_dataset(&dataset_id(&fixture));
            let spec = spec(&fixture);
            (case, ds, spec, fixture)
        })
        .collect()
}

fn kind(fixture: &Value) -> &str {
    fixture["spec"]["kind"].as_str().expect("spec.kind")
}

fn model_kind(fixture: &Value) -> r_model::ModelKind {
    match kind(fixture) {
        "regress" => r_model::ModelKind::Regress,
        "logistic" => r_model::ModelKind::Logistic,
        other => panic!("unknown model kind {other}"),
    }
}

fn expected_leaf_matches(actual: &Estimate, expected: &Value, class: &str) -> bool {
    let tol = match class {
        "closed_form" => ToleranceClass::ClosedForm.tolerance(),
        "iterative" => ToleranceClass::Iterative.tolerance(),
        other => panic!("unknown tolerance class {other}"),
    };
    match expected {
        Value::Number(n) => actual
            .value()
            .is_some_and(|a| ToleranceClass::passes(a, n.as_f64().expect("fixture f64"), tol)),
        Value::Object(m) if m.contains_key("undefined") => match actual {
            Estimate::Undefined { reason } => Some(reason.code()) == m["undefined"].as_str(),
            Estimate::Value(_) => false,
        },
        other => panic!("bad model expected leaf {other}"),
    }
}

#[test]
fn every_model_path_has_explain_trace() {
    let cases = model_cases();
    assert!(!cases.is_empty());
    let mut checked = 0usize;
    for (case, ds, spec, fixture) in &cases {
        let procedure = kind(fixture);
        let options = serde_json::to_value(spec).expect("spec serializes");
        for (path, expected) in fixture["results"].as_object().expect("results object") {
            let explanation = explain_procedure(ds, procedure, &options, path)
                .unwrap_or_else(|e| panic!("{case}: {path}: {e}"));
            assert_eq!(explanation.statistic, *path);
            assert_eq!(explanation.steps.len(), 1, "{case}: {path}");
            let step = &explanation.steps[0];
            let prefix = format!("method.{procedure}_");
            assert!(
                step.formula.starts_with(&prefix),
                "{case}: {path}: regression-specific formula id, got {}",
                step.formula
            );
            assert!(
                !step.formula.ends_with("qr_linear_regression")
                    && !step.formula.ends_with("irls_logistic_regression"),
                "{case}: {path}: generic Task 4/5 placeholder formula {}",
                step.formula
            );
            let class = fixture["class"][path].as_str().expect("leaf class");
            assert!(
                expected_leaf_matches(&step.result, expected, class),
                "{case}: {path}: trace result {:?}, fixture {expected}",
                step.result
            );
            checked += 1;
        }
    }
    assert!(checked > 500, "the model corpus has hundreds of leaves");
}

#[test]
fn r_script_matches_golden_for_each_case() {
    let mut populated = 0usize;
    for (case, ds, spec, fixture) in model_cases() {
        if fixture["results"]
            .as_object()
            .expect("results object")
            .is_empty()
        {
            continue;
        }
        populated += 1;
        let procedure = kind(&fixture);
        let options = serde_json::to_value(&spec).expect("spec serializes");
        let export = export_r(&ds, None, procedure, &options, "00")
            .unwrap_or_else(|e| panic!("{case}: export_r: {e}"));
        assert!(
            export.data_csv.is_some(),
            "{case}: model export has data.csv"
        );
        let direct = r_model::script(model_kind(&fixture), &spec, "data.csv");
        assert!(
            export.script.contains(&direct),
            "{case}: export_r does not embed r_model::script output"
        );
        assert!(
            export.script.contains("data.csv"),
            "{case}: reads the exported CSV"
        );
        assert!(
            export.script.contains("epi_walk"),
            "{case}: labelled output printer"
        );
        if procedure == "logistic" {
            assert!(
                export.script.contains("confint.default"),
                "{case}: logistic Wald limits use the owner-approved R path"
            );
            assert!(
                export
                    .script
                    .contains("anova(null_fit, fit, test = \"Rao\")"),
                "{case}: logistic score test uses R's Rao anova"
            );
            assert!(
                !export.script.contains("crossprod(u, solve(info, u))"),
                "{case}: export must not hand-compute the Rao quadratic form"
            );
        }
        let call = fixture["r"]["call"].as_str().expect("fixture r.call");
        let fit_family = if procedure == "regress" { "lm" } else { "glm" };
        assert!(
            call.starts_with(&format!("{fit_family}(")),
            "{case}: fixture call family"
        );
        assert!(
            export.script.contains(fit_family),
            "{case}: script emits {fit_family}"
        );
        for term in fixture["spec"]["terms"].as_array().expect("terms") {
            let text = term.as_str().expect("term");
            for variable in text
                .split('*')
                .map(|part| part.trim_start_matches('(').trim_end_matches(')'))
            {
                assert!(
                    export.script.contains(&format!("\"{variable}\"")),
                    "{case}: script names model variable {variable:?}"
                );
            }
        }
    }
    assert_eq!(populated, 18, "18 populated model corpus cases export");
}

#[test]
fn logistic_script_scopes_method_note_irls_to_iterations_neg2ll_and_lr() {
    let (case, ds, spec, _) = model_cases()
        .into_iter()
        .find(|(.., f)| kind(f) == "logistic" && !f["results"].as_object().unwrap().is_empty())
        .expect("populated logistic case");
    let options = serde_json::to_value(&spec).expect("spec serializes");
    let script = export_r(&ds, None, "logistic", &options, "00")
        .unwrap_or_else(|e| panic!("{case}: export_r: {e}"))
        .script;
    assert_eq!(script.matches("epiora_irls <- function").count(), 1);
    let documented = concat!(
        "# Epiora's documented IRLS rule (docs/methods/regression.md), not an independent glm oracle: ",
        "used only for iterations, neg2ll and the LR test.\n",
        "epiora_irls <- function"
    );
    assert!(
        script.contains(documented) && script.contains("anova(null_fit, fit, test = \"Rao\")"),
        "{case}: labelled IRLS definition and R-native Rao path"
    );
    let ls: Vec<_> = script
        .lines()
        .filter(|l| l.contains("epiora_irls"))
        .collect();
    assert_eq!(ls.len(), 2, "{case}: definition plus sole call: {ls:?}");
    assert!(ls[0].starts_with("epiora_irls <- function"));
    assert_eq!(ls[1].trim(), "irls <- epiora_irls(xmat, yv)");
    let paths = ["coef_extract", "score_test", "score_stat"];
    assert!(paths.iter().all(|p| script.contains(p)));
    for line in script
        .lines()
        .filter(|l| paths.iter().any(|p| l.contains(p)))
    {
        assert!(
            !line.contains("epiora_irls") && !line.contains("irls"),
            "{case}: IRLS leaked into coef/score path: {line}"
        );
    }
}
fn bool_column(name: &str, values: &[bool]) -> Column {
    Column {
        name: name.to_string(),
        data: ColumnData::Boolean(values.iter().map(|v| Some(*v)).collect()),
    }
}

fn real_column(name: &str, values: &[f64]) -> Column {
    Column {
        name: name.to_string(),
        data: ColumnData::Real(values.iter().map(|v| Some(*v)).collect()),
    }
}

#[test]
fn events_per_variable_note_below_ten() {
    let x: Vec<f64> = (0..30).map(|i| (i % 7) as f64 - 3.0).collect();
    let y: Vec<bool> = (0..30).map(|i| matches!(i % 10, 3 | 6 | 9)).collect();
    assert_eq!(y.iter().filter(|v| **v).count(), 9);
    let ds = Dataset::new(
        "epv_low",
        1,
        vec![bool_column("y", &y), real_column("x", &x)],
    )
    .expect("dataset");
    let spec = ModelSpec {
        dependent: "y".to_string(),
        terms: vec![Term::Var("x".to_string())],
        weight: None,
        intercept: true,
        conf: 0.95,
    };
    let output = logistic_proc::run(&ds, &spec, &ctx()).expect("low-EPV logistic fit");
    let note = output
        .notes
        .iter()
        .find(|note| note.code == "events_per_variable_below_10")
        .expect("events-per-variable note");
    assert_eq!(note.values["events"], 9.0);
    assert_eq!(note.values["predictor_columns"], 1.0);
    assert_eq!(note.values["events_per_variable"], 9.0);
    for family in ["coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p"] {
        assert!(
            note.statistics
                .iter()
                .any(|s| s == &format!("logistic.{family}.x")),
            "logistic.{family}.x in {:?}",
            note.statistics
        );
    }

    let y_high: Vec<bool> = (0..30).map(|i| i % 2 == 0).collect();
    let ds_high = Dataset::new(
        "epv_high",
        1,
        vec![bool_column("y", &y_high), real_column("x", &x)],
    )
    .expect("dataset");
    let output_high = logistic_proc::run(&ds_high, &spec, &ctx()).expect("high-EPV logistic fit");
    assert!(
        !output_high
            .notes
            .iter()
            .any(|note| note.code == "events_per_variable_below_10"),
        "15 events in one predictor column is not below the rule: {:?}",
        output_high.notes
    );
}
