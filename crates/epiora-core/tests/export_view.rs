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
31 - HIVALUE = 1\n\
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
# 31 - HIVALUE = 1\n\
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

#[cfg(feature = "corpus")]
struct NoLinks;

#[cfg(feature = "corpus")]
impl epiora_lang::LinkedDatasets for NoLinks {
    fn get(&self, _name: &str) -> Option<&Dataset> {
        None
    }

    fn link(&self, _parent: &str, _child: &str) -> Option<&epiora_core::dataset::DatasetLink> {
        None
    }
}

#[cfg(feature = "corpus")]
fn recipe_comments(script: &str) -> String {
    let start = script
        .lines()
        .position(|line| line == "# Recipe (Epi Info commands, not executed by this script):")
        .expect("script carries the recipe comment header");
    let mut lines = Vec::new();
    for line in script.lines().skip(start + 1) {
        if line.is_empty() {
            break;
        }
        lines.push(line.strip_prefix("# ").expect("recipe lines are comments"));
    }
    assert!(!lines.is_empty(), "recipe comment block is empty");
    lines.join("\n")
}

#[cfg(feature = "corpus")]
fn csv_agegrp(csv: &str) -> Vec<Option<i64>> {
    let mut lines = csv.lines();
    let header = lines.next().expect("data.csv has a header");
    assert_eq!(header.split(',').next_back(), Some("AGEGRP"));
    lines
        .map(|line| {
            let cell = line.rsplit(',').next().expect("row has AGEGRP");
            if cell == "\u{2205}" {
                None
            } else {
                Some(cell.parse::<i64>().expect("AGEGRP CSV cell is integer"))
            }
        })
        .collect()
}

/// The corpus case's materialized CSV is what the recipe stamped in
/// its own script produces through epiora-lang's parser and replay —
/// not through a second implementation of the RECODE rule.
#[cfg(feature = "corpus")]
#[test]
fn working_view_cases_match_recipe_semantics() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures");
    let datasets = epiora_core::corpus::load_datasets(&root).expect("corpus datasets");
    let source = datasets.get("oswego").expect("oswego corpus dataset");
    let cases = epiora_core::export::corpus_views::working_view_case_exports(&datasets)
        .expect("working-view cases");
    let case = cases
        .iter()
        .find(|case| case.name == "freq_agegrp")
        .expect("freq_agegrp case");
    let csv = String::from_utf8(
        case.export
            .data_csv
            .clone()
            .expect("working-view case has data.csv"),
    )
    .expect("data.csv is UTF-8");
    let recipe = epiora_lang::Recipe::parse(&recipe_comments(&case.export.script))
        .expect("recipe comments parse as a recipe");
    let replayed = epiora_lang::replay(source, &NoLinks, &recipe)
        .expect("recipe replays over oswego")
        .materialize();
    let csv_agegrp = csv_agegrp(&csv);
    assert_eq!(replayed.row_count(), csv_agegrp.len());
    assert_eq!(replayed.row_count(), 46);
    let agegrp = match &replayed.column("AGEGRP").expect("AGEGRP column").data {
        ColumnData::Integer(values) => values.clone(),
        other => panic!("AGEGRP is {:?}, not integer", other.value_type()),
    };
    assert_eq!(agegrp, csv_agegrp);
    let ill = match &replayed.column("ILL").expect("ILL column").data {
        ColumnData::Integer(values) => values,
        other => panic!("ILL is {:?}, not integer", other.value_type()),
    };
    assert!(ill.iter().all(|value| *value == Some(1)));
    let zero = agegrp.iter().filter(|value| **value == Some(0)).count();
    let one = agegrp.iter().filter(|value| **value == Some(1)).count();
    let missing = agegrp.iter().filter(|value| value.is_none()).count();
    assert_eq!((zero, one, missing), (16, 30, 0));
    eprintln!(
        "working_view_cases_match_recipe_semantics: rows=46, AGEGRP 0={zero}, 1={one}, missing={missing}"
    );
}
