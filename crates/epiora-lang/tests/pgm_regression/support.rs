//! Shared fixture, parity-case and EI7 leaf helpers for
//! `tests/pgm_regression.rs` (kept separate for the file-size rule).

use super::common::corpus::root;
use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::model::{ModelSpec, Term};
use epiora_core::procedures::{logistic, regress, RunContext};
use epiora_core::snapshot::encode_snapshot;
use epiora_core::EngineError;
use epiora_lang::{parse_program, Statement};
use epiora_legacy::batch::{decode_batch, RawData};
use epiora_mdb::Mdb;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::PathBuf;

pub fn ctx() -> RunContext {
    RunContext {
        timestamp: "2026-10-30T12:00:00Z".into(),
        project: None,
        working_view: None,
    }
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

pub fn load_json_dataset(id: &str) -> Dataset {
    let path = root().join(format!("fixtures/data/{id}.dataset.json"));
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

pub fn model_spec(fixture: &Value) -> ModelSpec {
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

pub fn fixture_dataset_id(fixture: &Value) -> String {
    fixture["data"]
        .as_str()
        .expect("data")
        .strip_prefix("fixtures/data/")
        .and_then(|s| s.strip_suffix(".dataset.json"))
        .expect("model data path")
        .to_string()
}

/// Epi Info field type 11 (YesNo) names from the direct table view's
/// `metaFields` rows, upper-cased for comparison. A sample table is
/// named `<DataTableName><ViewId>` (`Oswego12`, `EvansCounty7`); using
/// both metadata columns avoids guessing where the view name ends when
/// that name itself ends in a digit. Direct `.mdb` bytes store YesNo
/// values as byte integers, while Epi Info models their project type.
fn yes_no_fields(mdb: &Mdb, table: &str) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    let Ok(bytes) = mdb.batch("metaFields", 0, u32::MAX) else {
        return out;
    };
    let Ok(raw) = decode_batch(&bytes) else {
        return out;
    };
    let names = raw.columns.iter().find(|c| c.name == "Name");
    let types = raw.columns.iter().find(|c| c.name == "FieldTypeId");
    let views = raw.columns.iter().find(|c| c.name == "ViewId");
    let data_tables = raw.columns.iter().find(|c| c.name == "DataTableName");
    let (Some(names), Some(types), Some(views), Some(data_tables)) =
        (names, types, views, data_tables)
    else {
        return out;
    };
    let (
        RawData::Text(names),
        RawData::Int(types),
        RawData::Int(views),
        RawData::Text(data_tables),
    ) = (&names.data, &types.data, &views.data, &data_tables.data)
    else {
        return out;
    };
    let mut view_id = None;
    for (i, data_table) in data_tables.iter().enumerate() {
        if let (Some(data_table), Some(id)) = (data_table, views.get(i).and_then(|x| *x)) {
            if format!("{data_table}{id}").eq_ignore_ascii_case(table) {
                view_id = Some(id);
                break;
            }
        }
    }
    let Some(view_id) = view_id else {
        return out;
    };
    for (i, field_type) in types.iter().enumerate() {
        let this_view = views.get(i).and_then(|x| *x) == Some(view_id);
        if this_view && *field_type == Some(11) {
            if let Some(Some(name)) = names.get(i) {
                out.insert(name.to_ascii_uppercase());
            }
        }
    }
    out
}

/// A raw EI7 table with YesNo columns kept Boolean (regression's
/// type-driven categorical rule), rather than the LIST corpus's 0/1
/// integer display type.
pub fn model_table(file: &str, table: &str) -> Dataset {
    let path = root().join(format!("fixtures/legacy/samples/ei7/{file}/{file}.mdb"));
    let mdb = Mdb::open(&path).unwrap_or_else(|e| panic!("open {path:?}: {e}"));
    let yes_no = yes_no_fields(&mdb, table);
    let bytes = mdb.batch(table, 0, u32::MAX).expect("batch");
    let raw = decode_batch(&bytes).expect("decode");
    let mut cols = Vec::new();
    for c in &raw.columns {
        let data = match &c.data {
            RawData::Int(v) if yes_no.contains(&c.name.to_ascii_uppercase()) => {
                ColumnData::Boolean(v.iter().map(|x| x.map(|n| n != 0)).collect())
            }
            RawData::Int(v) => ColumnData::Integer(v.clone()),
            RawData::Float(v) => ColumnData::Real(v.clone()),
            RawData::Text(v) => ColumnData::Text(v.clone()),
            RawData::Bool(v) => ColumnData::Boolean(v.clone()),
            RawData::DateTime(v) => ColumnData::DateTime(
                v.iter()
                    .map(|x| x.map(|s| ((s - 25569.0) * 86400.0).round() as i64))
                    .collect(),
            ),
            RawData::BinarySkipped => continue,
        };
        cols.push(Column {
            name: c.name.clone(),
            data,
        });
    }
    Dataset::new(table, 1, cols).expect("raw model table")
}

pub fn command_spec(command: &str) -> (&'static str, ModelSpec) {
    let program = parse_program(command).expect("fixture regression command parses");
    assert_eq!(program.statements.len(), 1);
    match &program.statements[0].node {
        Statement::Regress { spec, .. } => ("regress", spec.clone()),
        Statement::Logistic { spec, .. } => ("logistic", spec.clone()),
        other => panic!("{command:?} parsed as {other:?}"),
    }
}

/// The parity `ctx_json`. `dataset` is the model binding's explicit
/// identity sidecar: canonical snapshot bytes do not carry id/version,
/// while receipt construction must stamp the source dataset exactly
/// as `means` does. `project` makes receipt v2; adding `working_view`
/// makes receipt v4.
pub fn stamped_ctx(ds: &Dataset, working_view: bool) -> Value {
    let mut ctx = json!({
        "timestamp": "2026-10-30T12:00:00Z",
        "project": { "id": "parity-project", "name": "Parity Project" },
        "dataset": { "id": ds.id(), "version": ds.version() },
    });
    if working_view {
        ctx["working_view"] = json!({
            "source": { "id": ds.id(), "version": ds.version(), "sha256": ds.content_hash_hex() },
            "recipe_text": "",
            "recipe_sha256": "0".repeat(64),
            "view_sha256": ds.content_hash_hex(),
        });
    }
    ctx
}

fn run_context(ctx_json: &Value) -> Result<RunContext, EngineError> {
    let mut stripped = ctx_json.clone();
    if let Some(obj) = stripped.as_object_mut() {
        obj.remove("dataset");
    }
    serde_json::from_value(stripped).map_err(|e| EngineError::InvalidOptions {
        reason: format!("ctx_json is not a RunContext: {e}"),
    })
}

fn direct_output(
    kind: &str,
    ds: &Dataset,
    spec: &ModelSpec,
    ctx_json: &Value,
) -> Result<String, EngineError> {
    let ctx = run_context(ctx_json)?;
    match kind {
        "regress" => serde_json::to_string(&regress::run(ds, spec, &ctx)?).map_err(|e| {
            EngineError::InvalidOptions {
                reason: format!("regress output does not serialize: {e}"),
            }
        }),
        "logistic" => serde_json::to_string(&logistic::run(ds, spec, &ctx)?).map_err(|e| {
            EngineError::InvalidOptions {
                reason: format!("logistic output does not serialize: {e}"),
            }
        }),
        other => panic!("unknown model kind {other}"),
    }
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn parity_line(input: &str, result: &Result<String, EngineError>) -> String {
    let mut line = String::from("{\"input\":");
    line.push_str(&serde_json::to_string(input).unwrap());
    match result {
        Ok(out) => {
            line.push_str(",\"ok\":");
            line.push_str(&serde_json::to_string(out).unwrap());
        }
        Err(e) => {
            line.push_str(",\"err\":{\"code\":");
            line.push_str(&serde_json::to_string(e.code()).unwrap());
            line.push_str(",\"message\":");
            line.push_str(&serde_json::to_string(&e.to_string()).unwrap());
            line.push('}');
        }
    }
    line.push('}');
    line
}

/// Runs one case through the direct native procedures and through the
/// exported binding's native shim, requires byte equality, and appends
/// the JSONL input/output pair the real wasm32 node test replays.
pub fn push_parity_case(
    lines: &mut Vec<String>,
    name: &str,
    kind: &str,
    ds: &Dataset,
    spec: &ModelSpec,
    ctx_json: &Value,
) {
    let snapshot = encode_snapshot(ds);
    let spec_json = serde_json::to_string(spec).expect("spec json");
    let ctx_text = serde_json::to_string(ctx_json).expect("ctx json");
    let input = serde_json::to_string(&json!({
        "kind": kind,
        "snapshot": hex_encode(&snapshot),
        "spec": spec_json,
        "ctx": ctx_text,
    }))
    .expect("input json");
    let direct = direct_output(kind, ds, spec, ctx_json);
    let bound = if kind == "regress" {
        epiora_model_wasm::native_regress(&snapshot, &spec_json, &ctx_text)
    } else {
        epiora_model_wasm::native_logistic(&snapshot, &spec_json, &ctx_text)
    };
    assert_eq!(
        bound, direct,
        "{name}: wasm binding surface != native engine"
    );
    lines.push(parity_line(&input, &direct));
}

pub fn cases_path() -> PathBuf {
    root().join("target/parity/epiora-model-wasm-cases.jsonl")
}

/// Resolves one EI7 registry-style path against a serialized model
/// result. Coefficient-family terms are the whole final component
/// (they may themselves contain dots); `f_test.<term>` is the square
/// of the engine's coefficient t statistic.
pub fn leaf_at(actual: &Value, path: &str) -> Option<Value> {
    let (_, rest) = path.split_once('.')?;
    for family in [
        "or_ci_lower",
        "or_ci_upper",
        "ci_lower",
        "ci_upper",
        "coef",
        "se",
        "t",
        "z",
        "p",
        "or",
        "f_test",
    ] {
        if let Some(term) = rest.strip_prefix(&format!("{family}.")) {
            if family == "f_test" {
                let t = actual.get("t")?.get(term)?.as_f64()?;
                return Some(json!(t * t));
            }
            return actual.get(family)?.get(term).cloned();
        }
    }
    let mut node = actual;
    for segment in rest.split('.') {
        node = node.get(segment)?;
    }
    Some(node.clone())
}

pub fn statistic_and_term(path: &str) -> (String, String) {
    let rest = path.split_once('.').map(|(_, r)| r).unwrap_or(path);
    for family in [
        "or_ci_lower",
        "or_ci_upper",
        "ci_lower",
        "ci_upper",
        "coef",
        "se",
        "t",
        "z",
        "p",
        "or",
        "f_test",
    ] {
        if let Some(term) = rest.strip_prefix(&format!("{family}.")) {
            return (family.to_string(), term.to_string());
        }
    }
    (rest.to_string(), "-".to_string())
}
