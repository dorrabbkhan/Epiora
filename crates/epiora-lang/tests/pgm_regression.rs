//! v1.2 Task 6 — REGRESS/LOGISTIC parsing and planning, the
//! wasm/native bit-parity case writer, and the plan-specified EI7
//! comparison harness Task 7 runs with `--include-ignored`.

#[path = "pgm_regression/support.rs"]
mod support;

use common::corpus::{read_target, root, Fixture};
use epiora_core::model::Term;
use epiora_core::procedures::{logistic, regress};
use epiora_lang::{parse_program, plan, register, Action, Statement, Status};
use serde_json::Value;
use support::{
    cases_path, command_spec, ctx, fixture_dataset_id, leaf_at, load_json_dataset, model_spec,
    model_table, push_parity_case, stamped_ctx, statistic_and_term,
};

mod common;

#[test]
fn pgm_regress_and_logistic_parse_and_plan() {
    let text = concat!(
        "REGRESS Birthweight = (SEX) Estriol*Age WEIGHTVAR=WT ",
        "PVALUE=95% TITLETEXT=\"Birth weight\"\n",
        "LOGISTIC ILL = AGE (SEX) NOINTERCEPT PVALUE=0.90\n"
    );
    let program = parse_program(text).expect("regression program parses");
    assert_eq!(program.statements.len(), 2);
    match &program.statements[0].node {
        Statement::Regress { spec, title } => {
            assert_eq!(spec.dependent, "Birthweight");
            assert_eq!(
                spec.terms,
                vec![
                    Term::Var("(SEX)".to_string()),
                    Term::Interaction(vec![
                        Term::Var("Estriol".to_string()),
                        Term::Var("Age".to_string()),
                    ]),
                ]
            );
            assert_eq!(spec.weight.as_deref(), Some("WT"));
            assert!(spec.intercept);
            assert_eq!(spec.conf, 0.95);
            assert_eq!(title.as_deref(), Some("Birth weight"));
        }
        other => panic!("REGRESS parsed as {other:?}"),
    }
    match &program.statements[1].node {
        Statement::Logistic { spec, title } => {
            assert_eq!(spec.dependent, "ILL");
            assert_eq!(
                spec.terms,
                vec![Term::Var("AGE".to_string()), Term::Var("(SEX)".to_string()),]
            );
            assert_eq!(spec.weight, None);
            assert!(!spec.intercept);
            assert_eq!(spec.conf, 0.90);
            assert_eq!(title, &None);
        }
        other => panic!("LOGISTIC parsed as {other:?}"),
    }

    assert_eq!(
        register().command("REGRESS").unwrap().status,
        Status::Supported
    );
    assert_eq!(
        register().command("LOGISTIC").unwrap().status,
        Status::Supported
    );
    let actions = plan(&program, register());
    match &actions[0] {
        Action::Regress {
            line,
            spec,
            may_differ,
        } => {
            assert_eq!(*line, 1);
            assert_eq!(spec.dependent, "Birthweight");
            assert!(!may_differ);
        }
        other => panic!("first action {other:?}"),
    }
    assert!(
        matches!(&actions[1], Action::Note { line: 1, text } if text.contains("Birth weight")),
        "TITLETEXT is a note action: {actions:?}"
    );
    match &actions[2] {
        Action::Logistic {
            line,
            spec,
            may_differ,
        } => {
            assert_eq!(*line, 2);
            assert_eq!(spec.dependent, "ILL");
            assert!(!may_differ);
        }
        other => panic!("third action {other:?}"),
    }
}

#[test]
fn matchvar_is_unsupported_with_version() {
    let program = parse_program("LOGISTIC ILL = AGE MATCHVAR=SEX\n").expect("parses");
    let actions = plan(&program, register());
    assert_eq!(actions.len(), 1);
    match &actions[0] {
        Action::Unsupported {
            line,
            command,
            target_version,
            error_code,
        } => {
            assert_eq!(*line, 1);
            assert_eq!(command, "MATCHVAR");
            assert_eq!(target_version.as_deref(), Some("1.5"));
            assert_eq!(error_code.as_deref(), Some("model_unsupported_option"));
        }
        other => panic!("MATCHVAR planned as {other:?}"),
    }
}

#[test]
fn model_wasm_matches_native_bit_for_bit() {
    let mut lines = Vec::new();
    let model_dir = root().join("fixtures/model");
    let mut files: Vec<_> = std::fs::read_dir(&model_dir)
        .expect("fixtures/model")
        .map(|e| e.expect("entry").path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    assert!(!files.is_empty());
    for path in files {
        let fixture: Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("read fixture"))
                .expect("parse fixture");
        let ds = load_json_dataset(&fixture_dataset_id(&fixture));
        let spec = model_spec(&fixture);
        let kind = fixture["spec"]["kind"].as_str().expect("kind");
        let name = format!("model/{}", path.file_stem().unwrap().to_string_lossy());
        push_parity_case(
            &mut lines,
            &name,
            kind,
            &ds,
            &spec,
            &stamped_ctx(&ds, false),
        );
    }

    for stem in ["regress", "logistic"] {
        let path = root().join(format!("fixtures/ei7/v12/{stem}.json"));
        let fixture: Fixture =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("read ei7 fixture"))
                .expect("parse ei7 fixture");
        let mut current = None;
        for step in &fixture.steps {
            let command = step.command.trim();
            let upper = command.to_ascii_uppercase();
            if upper.starts_with("READ ") {
                let (file, table) = read_target(command[4..].trim());
                current = Some(model_table(&file, &table));
            } else if upper.starts_with("REGRESS ") || upper.starts_with("LOGISTIC ") {
                let (kind, spec) = command_spec(command);
                let ds = current.as_ref().expect("READ before model command");
                let name = format!("ei7/{stem}/L{}", step.line);
                push_parity_case(&mut lines, &name, kind, ds, &spec, &stamped_ctx(ds, true));
            }
        }
    }
    assert!(lines.len() >= 10, "model parity cases are vacuous");
    let path = cases_path();
    std::fs::create_dir_all(path.parent().unwrap()).expect("parity dir");
    std::fs::write(&path, format!("{}\n", lines.join("\n"))).expect("write parity cases");
    eprintln!(
        "parity: wrote {} model case lines to {}",
        lines.len(),
        path.display()
    );
}

#[test]
#[ignore] // plan Task 7 Step 1 runs this comparison with --include-ignored.
fn ei7_comparison() {
    let mut mismatches = Vec::new();
    for stem in ["regress", "logistic"] {
        let path = root().join(format!("fixtures/ei7/v12/{stem}.json"));
        let fixture: Fixture =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("read ei7 fixture"))
                .expect("parse ei7 fixture");
        let mut current = None;
        for step in &fixture.steps {
            let command = step.command.trim();
            let upper = command.to_ascii_uppercase();
            if upper.starts_with("READ ") {
                let (file, table) = read_target(command[4..].trim());
                current = Some(model_table(&file, &table));
                continue;
            }
            if !(upper.starts_with("REGRESS ") || upper.starts_with("LOGISTIC ")) {
                continue;
            }
            let case = format!("ei7/{stem}/L{}", step.line);
            let (kind, spec) = command_spec(command);
            let ds = current.as_ref().expect("READ before model command");
            let output = match kind {
                "regress" => {
                    regress::run(ds, &spec, &ctx()).map(|o| serde_json::to_value(o.result).unwrap())
                }
                _ => logistic::run(ds, &spec, &ctx())
                    .map(|o| serde_json::to_value(o.result).unwrap()),
            };
            for (stat_path, pin) in &step.results {
                let (statistic, term) = statistic_and_term(stat_path);
                let leaf = output
                    .as_ref()
                    .ok()
                    .and_then(|actual| leaf_at(actual, stat_path));
                let tol = 0.5 * libm::pow(10.0, f64::from(-pin.decimals));
                let pass = leaf
                    .as_ref()
                    .and_then(Value::as_f64)
                    .is_some_and(|actual| libm::fabs(actual - pin.value) <= tol);
                if !pass {
                    let engine = match (&output, &leaf) {
                        (Err(e), _) => format!("error {}: {e}", e.code()),
                        (Ok(_), Some(v)) => serde_json::to_string(v).expect("leaf json"),
                        (Ok(_), None) => "missing".to_string(),
                    };
                    mismatches.push(format!(
                        "case={case} statistic={statistic} term={term} engine={engine} ei7={}",
                        pin.value
                    ));
                }
            }
        }
    }
    for mismatch in &mismatches {
        eprintln!("{mismatch}");
    }
    assert!(
        mismatches.is_empty(),
        "{} EI7 mismatches beyond ei7_display (printed above)",
        mismatches.len()
    );
}
