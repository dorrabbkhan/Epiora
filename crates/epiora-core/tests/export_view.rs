//! R export over a working view (v1.1 Task 20, spec §8.3): the CSV
//! is the materialized view and the canonical recipe rides in the
//! script as comments, never as executable R.

use epiora_core::dataset::{Column, ColumnData, Dataset};
use epiora_core::export::export_r;
use epiora_core::receipt::{DatasetStamp, WorkingViewStamp};
use serde_json::{json, Value};
use sha2::Digest;

const RECIPE: &str = "AS-OF 2026-11-22 00:00:00\n\
RECODE AGE TO AGEGRP\n\
LOVALUE - 30 = 0\n\
41 - HIVALUE = 1\n\
END\n\
SELECT (ILL = 1)";

fn column(name: &str, data: ColumnData) -> Column {
    Column {
        name: name.to_string(),
        data,
    }
}

fn source_dataset() -> Dataset {
    Dataset::new(
        "oswego",
        1,
        vec![
            column("ILL", ColumnData::Integer(vec![Some(1), Some(1), Some(0)])),
            column(
                "AGE",
                ColumnData::Integer(vec![Some(20), Some(50), Some(30)]),
            ),
            column(
                "VANILLA",
                ColumnData::Integer(vec![Some(1), Some(0), Some(1)]),
            ),
        ],
    )
    .expect("source dataset")
}

fn materialized_view() -> Dataset {
    Dataset::new(
        "oswego",
        1,
        vec![
            column("ILL", ColumnData::Integer(vec![Some(1), Some(1)])),
            column("AGE", ColumnData::Integer(vec![Some(20), Some(50)])),
            column("VANILLA", ColumnData::Integer(vec![Some(1), Some(0)])),
            column("AGEGRP", ColumnData::Integer(vec![Some(0), Some(1)])),
        ],
    )
    .expect("materialized view")
}

fn sha256_text(text: &str) -> String {
    sha2::Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn stamp(source: &Dataset, view: &Dataset) -> WorkingViewStamp {
    WorkingViewStamp {
        source: DatasetStamp {
            id: source.id().to_string(),
            version: source.version(),
            sha256: source.content_hash_hex(),
        },
        recipe_text: RECIPE.to_string(),
        recipe_sha256: sha256_text(RECIPE),
        view_sha256: view.content_hash_hex(),
    }
}

fn freq_options() -> Value {
    json!({
        "variables": ["AGEGRP"],
        "stratify_by": null,
        "include_missing": false,
        "ci_method": "clopper_pearson"
    })
}

#[test]
fn csv_is_materialized_view() {
    let source = source_dataset();
    let view = materialized_view();
    let stamp = stamp(&source, &view);
    let export =
        export_r(&view, Some(&stamp), "freq", &freq_options(), "00").expect("working-view export");
    let csv = String::from_utf8(export.data_csv.expect("procedure export has data.csv"))
        .expect("data.csv is UTF-8");
    assert_eq!(csv, "ILL,AGE,VANILLA,AGEGRP\n1,20,1,0\n1,50,0,1\n");
}

#[test]
fn recipe_in_header_comments() {
    let source = source_dataset();
    let view = materialized_view();
    let stamp = stamp(&source, &view);
    let export =
        export_r(&view, Some(&stamp), "freq", &freq_options(), "00").expect("working-view export");
    let block = "# Recipe (Epi Info commands, not executed by this script):\n\
# AS-OF 2026-11-22 00:00:00\n\
# RECODE AGE TO AGEGRP\n\
# LOVALUE - 30 = 0\n\
# 41 - HIVALUE = 1\n\
# END\n\
# SELECT (ILL = 1)\n\n";
    assert!(export.script.contains(block), "{}", export.script);
    assert!(
        export.script.find(block).expect("recipe block")
            < export.script.find("epi_walk").expect("R prelude"),
        "recipe comments belong in the header, before executable R\n{}",
        export.script
    );
}
