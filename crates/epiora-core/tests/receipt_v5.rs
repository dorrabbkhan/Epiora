//! Receipt v5 tests (v1.2 plan Task 10): file-source receipts add a
//! canonical `source` block and seal it into `receipt_sha256` without
//! changing receipt versions 1–4.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::procedures::{tables, RunContext, TablesOptions, VarSpec};
use epiora_core::receipt::{
    canonical_json, CalculatorStamp, DatasetStamp, EngineStamp, ProjectStamp, Receipt, ReceiptV5,
    SourceFile, WorkingViewStamp,
};
use serde_json::{json, Value};
use sha2::Digest;
use std::collections::BTreeMap;
use std::path::Path;

const EXPECTED_V5: &str = r#"{"dataset":{"id":"working-view","sha256":"3333333333333333333333333333333333333333333333333333333333333333","version":2},"engine":{"git_sha":"0000000","name":"epiora-core","version":"1.0.0"},"exclusions":{"E":0},"options":{"include_missing":false,"variables":["E"]},"procedure":"freq","receipt_sha256":"0ad8e756976b1ebdb1b5b73ae51cbe9188199f5c7dda7fb6557bd14b1c5d20a3","receipt_version":5,"source":[{"dataset_hash":"4444444444444444444444444444444444444444444444444444444444444444","name":"oswego.csv","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","size":1234},{"dataset_hash":"4444444444444444444444444444444444444444444444444444444444444444","name":"lookup.xlsx","sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","size":5678}],"timestamp":"2026-12-05T00:00:00Z","validation":[],"working_view":{"recipe_sha256":"1111111111111111111111111111111111111111111111111111111111111111","recipe_text":"SELECT E = (+)","source":{"id":"source-dataset","sha256":"4444444444444444444444444444444444444444444444444444444444444444","version":1},"view_sha256":"2222222222222222222222222222222222222222222222222222222222222222"}}"#;

fn spec(name: &str) -> VarSpec {
    VarSpec {
        name: name.into(),
        levels: None,
    }
}

fn ctx() -> RunContext {
    RunContext {
        timestamp: "2026-10-30T12:00:00Z".into(),
        project: None,
        working_view: None,
    }
}

fn golden_dataset() -> Dataset {
    Dataset::new(
        "golden",
        1,
        vec![
            Column {
                name: "E".into(),
                data: ColumnData::Boolean(vec![
                    Some(true),
                    Some(true),
                    Some(true),
                    Some(true),
                    Some(false),
                    Some(false),
                    Some(false),
                    Some(false),
                ]),
            },
            Column {
                name: "I".into(),
                data: ColumnData::Boolean(vec![
                    Some(true),
                    Some(false),
                    Some(true),
                    Some(false),
                    Some(true),
                    Some(true),
                    Some(false),
                    Some(false),
                ]),
            },
            Column {
                name: "S".into(),
                data: ColumnData::Text(vec![
                    Some("x".into()),
                    Some("x".into()),
                    Some("y".into()),
                    Some("y".into()),
                    Some("x".into()),
                    Some("x".into()),
                    Some("y".into()),
                    Some("y".into()),
                ]),
            },
        ],
    )
    .expect("dataset")
}

fn golden_options() -> TablesOptions {
    TablesOptions {
        exposure: spec("E"),
        outcome: spec("I"),
        stratify_by: vec!["S".into()],
        include_missing: false,
    }
}

fn pin_engine(mut receipt: Receipt) -> Receipt {
    receipt.engine = EngineStamp {
        name: "epiora-core".into(),
        version: "1.0.0".into(),
        git_sha: "0000000".into(),
    };
    receipt.receipt_sha256 = receipt.sha256_hex();
    receipt
}

fn golden_v1_receipt() -> Receipt {
    pin_engine(
        tables(&golden_dataset(), &golden_options(), &ctx())
            .expect("tables")
            .receipt,
    )
}

fn source_dataset_stamp() -> DatasetStamp {
    DatasetStamp {
        id: "source-dataset".into(),
        version: 1,
        sha256: "44".repeat(32),
    }
}

fn working_view_stamp() -> WorkingViewStamp {
    WorkingViewStamp {
        source: source_dataset_stamp(),
        recipe_text: "SELECT E = (+)".into(),
        recipe_sha256: "11".repeat(32),
        view_sha256: "22".repeat(32),
    }
}

fn base_v4_receipt() -> Receipt {
    let mut exclusions = BTreeMap::new();
    exclusions.insert("E".to_string(), 0_u64);
    Receipt::new(
        DatasetStamp {
            id: "working-view".into(),
            version: 2,
            sha256: "33".repeat(32),
        },
        "freq".into(),
        json!({"include_missing": false, "variables": ["E"]}),
        vec![],
        exclusions,
        "2026-12-05T00:00:00Z".into(),
        EngineStamp {
            name: "epiora-core".into(),
            version: "1.0.0".into(),
            git_sha: "0000000".into(),
        },
        None,
        Some(working_view_stamp()),
    )
}

fn source_files() -> Vec<SourceFile> {
    vec![
        SourceFile {
            name: "oswego.csv".into(),
            size: 1234,
            sha256: "aa".repeat(32),
            dataset_hash: "44".repeat(32),
        },
        SourceFile {
            name: "lookup.xlsx".into(),
            size: 5678,
            sha256: "cc".repeat(32),
            dataset_hash: "44".repeat(32),
        },
    ]
}

fn receipt_v5() -> ReceiptV5 {
    ReceiptV5::from_receipt(base_v4_receipt(), source_files()).expect("dataset receipt seals as v5")
}

#[test]
fn receipt_v5_canonical_golden() {
    let canon = canonical_json(&serde_json::to_value(receipt_v5()).expect("serialize receipt v5"));
    assert_eq!(canon, EXPECTED_V5);
}

#[test]
fn receipts_v1_to_v4_unchanged() {
    let v1 = golden_v1_receipt();
    assert_eq!(v1.receipt_version, 1);
    let v1_canon = canonical_json(&serde_json::to_value(&v1).expect("serialize v1"));
    let golden = std::fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden/receipt_v1.json"),
    )
    .expect("golden receipt file");
    assert_eq!(v1_canon, golden.trim_end());

    let mut project_ctx = ctx();
    project_ctx.project = Some(ProjectStamp {
        id: "p1".into(),
        name: "Oswego".into(),
    });
    let v2 = pin_engine(
        tables(&golden_dataset(), &golden_options(), &project_ctx)
            .expect("tables")
            .receipt,
    );
    assert_eq!(v2.receipt_version, 2);
    let v2_value = serde_json::to_value(&v2).expect("serialize v2");
    assert!(v2_value.get("source").is_none());
    assert!(v2_value.get("working_view").is_none());

    let inputs = json!({"numerator": 3, "denominator": 5});
    let v3 = pin_engine(Receipt::for_calculator(
        CalculatorStamp {
            id: "proportion".into(),
            inputs: inputs.clone(),
        },
        "calc.proportion".into(),
        inputs,
        vec![],
        "2026-10-30T12:00:00Z".into(),
        EngineStamp {
            name: "epiora-core".into(),
            version: "1.0.0".into(),
            git_sha: "0000000".into(),
        },
    ));
    assert_eq!(v3.receipt_version, 3);
    let v3_value = serde_json::to_value(&v3).expect("serialize v3");
    assert!(v3_value.get("source").is_none());
    assert!(v3_value.get("dataset").is_none());
    assert!(v3_value.get("working_view").is_none());

    let v4 = base_v4_receipt();
    assert_eq!(v4.receipt_version, 4);
    let v4_value: Value = serde_json::to_value(&v4).expect("serialize v4");
    assert!(v4_value.get("source").is_none());
    assert!(v4_value.get("working_view").is_some());
}

#[test]
fn v5_hash_covers_source_block() {
    let sealed = receipt_v5();
    assert_eq!(sealed.receipt_sha256, sealed.sha256_hex());

    let mut altered = sealed.clone();
    altered.source[0].dataset_hash = "ee".repeat(32);
    assert_ne!(altered.sha256_hex(), sealed.receipt_sha256);

    let mut without_source = serde_json::to_value(&sealed).expect("serialize receipt v5");
    without_source
        .as_object_mut()
        .expect("receipt object")
        .remove("source");
    without_source
        .as_object_mut()
        .expect("receipt object")
        .remove("receipt_sha256");
    let digest = sha2::Sha256::digest(canonical_json(&without_source).as_bytes());
    let hash: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    assert_ne!(hash, sealed.receipt_sha256);
}
