//! `export-corpus <out-dir>` (v1.0 Task 17, spec §8.3): writes, for
//! every corpus fixture plus the built-in `hostile_text` dataset
//! case, `<out>/<case>/analysis.R` (and `data.csv` when the case
//! reads a dataset, and `expected.json`). `r-export.yml` runs each
//! script and compares the `EPIORA` lines to `expected.json`.

use epiora_core::corpus::{corpus_lines_with, load_datasets};
use epiora_core::export::corpus_datasets::{dataset_echo_export, hostile_text_dataset};
use epiora_core::export::corpus_export::case_export;
use epiora_core::export::corpus_views::working_view_case_exports;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

fn expected_stats(export: &epiora_core::export::corpus_export::CaseExport) -> Value {
    let mut values = Map::new();
    for (path, stat) in &export.expected {
        values.insert(
            path.clone(),
            json!({"value": stat.value, "class": stat.class}),
        );
    }
    json!({"kind": "stats", "values": Value::Object(values)})
}

fn write_case(dir: &Path, script: &str, data: Option<&[u8]>, expected: &Value) {
    fs::create_dir_all(dir).expect("create case dir");
    fs::write(dir.join("analysis.R"), script).expect("analysis.R");
    if let Some(csv) = data {
        fs::write(dir.join("data.csv"), csv).expect("data.csv");
    }
    fs::write(
        dir.join("expected.json"),
        serde_json::to_string_pretty(expected).expect("expected serializes"),
    )
    .expect("expected.json");
}

fn main() {
    let out: PathBuf = std::env::args().nth(1).map(Into::into).unwrap_or_else(|| {
        eprintln!("usage: export-corpus <out-dir> [fixtures-dir]");
        std::process::exit(2);
    });
    let root: PathBuf = std::env::args().nth(2).map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures"),
        Into::into,
    );
    let datasets = load_datasets(&root).unwrap_or_else(|e| panic!("datasets: {e}"));
    let lines = corpus_lines_with(&root, &datasets).unwrap_or_else(|e| panic!("corpus: {e}"));
    let mut n = 0_usize;
    let mut failures = Vec::new();
    for line in &lines {
        match case_export(&line.fixture, &line.output.actual, &datasets) {
            Ok(export) => {
                let dir = out.join(line.rel_path.trim_end_matches(".json"));
                write_case(
                    &dir,
                    &export.script,
                    export.data_csv.as_deref(),
                    &expected_stats(&export),
                );
                n += 1;
            }
            Err(e) => failures.push(format!("{}: {e}", line.rel_path)),
        }
    }
    // The built-in hostile-text dataset-echo case (Review Focus 4).
    let ds = hostile_text_dataset().expect("hostile dataset is well-formed");
    let (script, csv, cells) = dataset_echo_export(&ds);
    write_case(
        &out.join("dataset_echo/hostile_text"),
        &script,
        Some(&csv),
        &json!({"kind": "dataset", "cells": Value::Object(cells)}),
    );
    n += 1;
    match working_view_case_exports(&datasets) {
        Ok(cases) => {
            for case in cases {
                write_case(
                    &out.join("working_view").join(case.name),
                    &case.export.script,
                    case.export.data_csv.as_deref(),
                    &expected_stats(&case.export),
                );
                n += 1;
            }
        }
        Err(e) => failures.push(format!("working_view: {e}")),
    }
    // v1.2 REGRESS/LOGISTIC fixtures use the compact model schema.
    // Converted populated cases export through the production
    // `export_r` path; typed-error cases have no receipt/result tree
    // to reproduce and are outside R-export comparison scope.
    let model_dir = root.join("model");
    if model_dir.is_dir() {
        let mut paths: Vec<_> = fs::read_dir(&model_dir)
            .expect("read fixtures/model")
            .map(|entry| entry.expect("model dir entry").path())
            .filter(|path| path.extension().is_some_and(|x| x == "json"))
            .collect();
        paths.sort();
        for path in paths {
            let case = path
                .file_stem()
                .expect("model file stem")
                .to_string_lossy()
                .to_string();
            let raw: Value =
                serde_json::from_str(&fs::read_to_string(&path).expect("read model fixture"))
                    .expect("parse model fixture");
            if raw["results"]
                .as_object()
                .is_none_or(|results| results.is_empty())
            {
                continue;
            }
            let fixture = epiora_core::corpus::model::standard_fixture(&raw)
                .unwrap_or_else(|e| panic!("{case}: standard model fixture: {e}"));
            match case_export(&fixture, &Value::Null, &datasets) {
                Ok(export) => {
                    write_case(
                        &out.join("model").join(&case),
                        &export.script,
                        export.data_csv.as_deref(),
                        &expected_stats(&export),
                    );
                    n += 1;
                }
                Err(e) => failures.push(format!("model/{case}: {e}")),
            }
        }
    }
    for f in &failures {
        eprintln!("export-corpus: {f}");
    }
    if !failures.is_empty() {
        std::process::exit(1);
    }
    println!("export-corpus: wrote {n} cases to {}", out.display());
}
