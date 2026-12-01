//! Working-view R-export cases (v1.1 Task 20, spec §8.3). The input
//! is Oswego materialized as the recipe
//! `RECODE AGE TO AGEGRP …; SELECT (ILL = 1)` produces it; every case
//! exports that view through the same `export_r` the app uses, while
//! `expected.json` is computed by the engine and classed through the
//! validation registry.

use super::corpus_export::{CaseExport, ExpectedStat};
use super::r_script::export_r;
use crate::dataset::{Column, ColumnData, Dataset};
use crate::procedures::{
    freq, means, stats_json, tables, FreqOptions, MeansOptions, ProportionCi, RunContext,
    TablesOptions, TablesResult, VarSpec,
};
use crate::receipt::{DatasetStamp, WorkingViewStamp};
use crate::validation::{ToleranceClass, REGISTRY};
use crate::EngineError;
use serde_json::Value;
use sha2::Digest;
use std::collections::BTreeMap;

const RECIPE: &str = "AS-OF 2026-11-22 00:00:00\n\
RECODE AGE TO AGEGRP\n\
LOVALUE - 30 = 0\n\
31 - HIVALUE = 1\n\
END\n\
SELECT (ILL = 1)";

/// One `<out>/working_view/<name>` case.
pub struct WorkingViewCase {
    /// Case directory under `working_view/`.
    pub name: &'static str,
    /// Script, CSV and engine-valued expected map.
    pub export: CaseExport,
}

fn invalid(reason: impl Into<String>) -> EngineError {
    EngineError::InvalidOptions {
        reason: reason.into(),
    }
}

fn sha256_text(text: &str) -> String {
    let digest = sha2::Sha256::digest(text.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        hex.push(char::from_digit((byte >> 4) as u32, 16).unwrap_or('0'));
        hex.push(char::from_digit((byte & 0xf) as u32, 16).unwrap_or('0'));
    }
    hex
}

fn take(data: &ColumnData, rows: &[usize]) -> ColumnData {
    match data {
        ColumnData::Integer(v) => ColumnData::Integer(rows.iter().map(|&i| v[i]).collect()),
        ColumnData::Real(v) => ColumnData::Real(rows.iter().map(|&i| v[i]).collect()),
        ColumnData::Text(v) => ColumnData::Text(rows.iter().map(|&i| v[i].clone()).collect()),
        ColumnData::Boolean(v) => ColumnData::Boolean(rows.iter().map(|&i| v[i]).collect()),
        ColumnData::Date(v) => ColumnData::Date(rows.iter().map(|&i| v[i]).collect()),
        ColumnData::Time(v) => ColumnData::Time(rows.iter().map(|&i| v[i]).collect()),
        ColumnData::DateTime(v) => ColumnData::DateTime(rows.iter().map(|&i| v[i]).collect()),
    }
}

fn integer_column<'a>(ds: &'a Dataset, name: &str) -> Result<&'a [Option<i64>], EngineError> {
    match &ds.column(name)?.data {
        ColumnData::Integer(v) => Ok(v),
        other => Err(invalid(format!(
            "oswego working-view case: {name} is {:?}, not integer",
            other.value_type()
        ))),
    }
}

/// The materialized view the recipe produces: `AGEGRP` appended by
/// the RECODE (`LOVALUE - 30 = 0`, `31 - HIVALUE = 1`; a missing AGE
/// stays missing), then only rows with `ILL = 1`. This helper is case
/// construction only; replay correctness itself is covered in
/// `epiora-lang`, and the export under test receives only the view.
fn oswego_working_view(source: &Dataset) -> Result<(Dataset, WorkingViewStamp), EngineError> {
    let ill = integer_column(source, "ILL")?;
    let rows: Vec<usize> = ill
        .iter()
        .enumerate()
        .filter_map(|(i, value)| (*value == Some(1)).then_some(i))
        .collect();
    let mut columns: Vec<Column> = source
        .columns()
        .iter()
        .map(|c| Column {
            name: c.name.clone(),
            data: take(&c.data, &rows),
        })
        .collect();
    let age = integer_column(source, "AGE")?;
    columns.push(Column {
        name: "AGEGRP".to_string(),
        data: ColumnData::Integer(
            rows.iter()
                // Mirror the recipe's total integer-age rule: 31 and
                // above is 1; every other non-missing age is at most
                // 30 and is 0.
                .map(|&i| age[i].map(|age| if age >= 31 { 1 } else { 0 }))
                .collect(),
        ),
    });
    let view = Dataset::new(source.id(), source.version(), columns)?;
    let stamp = WorkingViewStamp {
        source: DatasetStamp {
            id: source.id().to_string(),
            version: source.version(),
            sha256: source.content_hash_hex(),
        },
        recipe_text: RECIPE.to_string(),
        recipe_sha256: sha256_text(RECIPE),
        view_sha256: view.content_hash_hex(),
    };
    Ok((view, stamp))
}

fn ctx(stamp: &WorkingViewStamp) -> RunContext {
    RunContext {
        timestamp: "2026-11-22T00:00:00Z".to_string(),
        project: None,
        working_view: Some(stamp.clone()),
    }
}

/// Replace concrete array positions with the registry's `[]` shape.
fn generic_indexes(path: &str) -> String {
    let mut out = String::new();
    let mut chars = path.chars();
    while let Some(c) = chars.next() {
        if c == '[' {
            out.push_str("[]");
            for c in chars.by_ref() {
                if c == ']' {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// The registry id for an emitted path. FREQ case output is wrapped
/// in the app result's `tables[i]` prefix; the registry names one
/// table's contents directly.
fn registry_id(family: &str, path: &str) -> String {
    let bare = if family == "freq" && path.starts_with("tables[") {
        match path.find('.') {
            Some(i) => &path[i + 1..],
            None => path,
        }
    } else {
        path
    };
    format!("{family}.{}", generic_indexes(bare))
}

fn class_of(family: &str, path: &str) -> Result<String, EngineError> {
    let id = registry_id(family, path);
    let coverage = REGISTRY
        .iter()
        .find(|coverage| coverage.statistic == id)
        .ok_or_else(|| {
            invalid(format!(
                "working-view case emits unregistered statistic {id}"
            ))
        })?;
    Ok(match coverage.class {
        ToleranceClass::ClosedForm => "closed_form",
        ToleranceClass::Iterative => "iterative",
    }
    .to_string())
}

/// Flattens the engine's serialized statistics into `expected.json`
/// leaves. Numbers are values, `{"undefined": …}` is a null leaf, and
/// labels/flags are not statistics.
fn flatten_engine(
    value: &Value,
    path: &str,
    family: &str,
    out: &mut BTreeMap<String, ExpectedStat>,
) -> Result<(), EngineError> {
    match value {
        Value::Number(n) => {
            if let Some(x) = n.as_f64() {
                out.insert(
                    path.to_string(),
                    ExpectedStat {
                        value: Some(x),
                        class: class_of(family, path)?,
                    },
                );
            }
        }
        Value::Object(map) if map.len() == 1 && map.contains_key("undefined") => {
            out.insert(
                path.to_string(),
                ExpectedStat {
                    value: None,
                    class: class_of(family, path)?,
                },
            );
        }
        Value::Object(map) => {
            for (key, child) in map {
                let child_path = if path.is_empty() {
                    key.clone()
                } else {
                    format!("{path}.{key}")
                };
                flatten_engine(child, &child_path, family, out)?;
            }
        }
        Value::Array(items) => {
            for (i, child) in items.iter().enumerate() {
                flatten_engine(child, &format!("{path}[{i}]"), family, out)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn expected(family: &str, actual: &Value) -> Result<BTreeMap<String, ExpectedStat>, EngineError> {
    let mut out = BTreeMap::new();
    flatten_engine(actual, "", family, &mut out)?;
    if out.is_empty() {
        return Err(invalid(format!(
            "working-view {family} case has no numeric statistics"
        )));
    }
    Ok(out)
}

fn case(
    name: &'static str,
    view: &Dataset,
    stamp: &WorkingViewStamp,
    procedure: &str,
    options: &Value,
    family: &str,
    actual: &Value,
) -> Result<WorkingViewCase, EngineError> {
    let receipt = format!("corpus:working_view/{name}");
    let export = export_r(view, Some(stamp), procedure, options, &receipt)?;
    Ok(WorkingViewCase {
        name,
        export: CaseExport {
            script: export.script,
            data_csv: export.data_csv,
            expected: expected(family, actual)?,
        },
    })
}

fn freq_case(view: &Dataset, stamp: &WorkingViewStamp) -> Result<WorkingViewCase, EngineError> {
    let options = FreqOptions {
        variables: vec!["AGEGRP".to_string()],
        stratify_by: None,
        include_missing: false,
        ci_method: ProportionCi::ClopperPearson,
    };
    let output = freq(view, &options, &ctx(stamp))?;
    let actual = serde_json::to_value(&output.result.tables)
        .map(|tables| serde_json::json!({ "tables": tables }))
        .map_err(|e| invalid(e.to_string()))?;
    let options_json = serde_json::to_value(&options).map_err(|e| invalid(e.to_string()))?;
    case(
        "freq_agegrp",
        view,
        stamp,
        "freq",
        &options_json,
        "freq",
        &actual,
    )
}

fn tables_case(view: &Dataset, stamp: &WorkingViewStamp) -> Result<WorkingViewCase, EngineError> {
    let spec = |name: &str| VarSpec {
        name: name.to_string(),
        levels: None,
    };
    let options = TablesOptions {
        exposure: spec("AGEGRP"),
        outcome: spec("VANILLA"),
        stratify_by: vec![],
        include_missing: false,
    };
    let output = tables(view, &options, &ctx(stamp))?;
    let TablesResult::TwoByTwo { crude, .. } = &output.result else {
        return Err(invalid("working-view TABLES case is not a 2×2"));
    };
    let actual = serde_json::to_value(crude).map_err(|e| invalid(e.to_string()))?;
    let options_json = serde_json::to_value(&options).map_err(|e| invalid(e.to_string()))?;
    case(
        "tables_agegrp_vanilla",
        view,
        stamp,
        "tables",
        &options_json,
        "two_by_two",
        &actual,
    )
}

fn means_case(view: &Dataset, stamp: &WorkingViewStamp) -> Result<WorkingViewCase, EngineError> {
    let options = MeansOptions {
        variable: "AGE".to_string(),
        group_by: Some("SEX".to_string()),
        include_missing: false,
    };
    let output = means(view, &options, &ctx(stamp))?;
    let actual = stats_json(&output.result, view.row_count() as u64)?;
    let options_json = serde_json::to_value(&options).map_err(|e| invalid(e.to_string()))?;
    case(
        "means_age_sex",
        view,
        stamp,
        "means",
        &options_json,
        "means",
        &actual,
    )
}

/// The three Task 20 cases: FREQ, TABLES and MEANS over one Oswego
/// working view. `export-corpus` writes each under `working_view/`.
pub fn working_view_case_exports(
    datasets: &BTreeMap<String, Dataset>,
) -> Result<Vec<WorkingViewCase>, EngineError> {
    let source = datasets
        .get("oswego")
        .ok_or_else(|| invalid("working-view cases need the oswego corpus dataset"))?;
    let (view, stamp) = oswego_working_view(source)?;
    if view.row_count() != 46 {
        return Err(invalid(format!(
            "working-view case expected 46 selected Oswego rows, got {}",
            view.row_count()
        )));
    }
    Ok(vec![
        freq_case(&view, &stamp)?,
        tables_case(&view, &stamp)?,
        means_case(&view, &stamp)?,
    ])
}
