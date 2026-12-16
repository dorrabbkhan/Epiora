//! Select-multiple detail-column helpers for Kobo/ODK exports. Platform
//! detail columns (`symptoms/fever`, `symptoms__fever` and their grouped
//! spellings) override space-separated source cells, while form-version
//! evidence keeps version-absent choices missing.

use crate::tabular::Table;
use crate::FormDatasetSpec;
use std::collections::{BTreeSet, HashMap};

pub(crate) fn version_column(table: &Table) -> Option<usize> {
    [
        "_version",
        "form_version",
        "FormVersion",
        "formversion",
        "version",
        "__version__",
        "_submission___version__",
    ]
    .iter()
    .find_map(|name| table.find_column(name))
}

pub(crate) fn version_value(table: &Table, row: usize) -> String {
    version_column(table)
        .map(|column| table.cell(row, column).to_string())
        .unwrap_or_default()
}

/// Infers versions in which a choice-detail column did not exist. A
/// rectangular export cannot distinguish "absent in this form version"
/// from "never selected" directly; the mapper uses the same evidence its
/// version-difference report uses: at least one populated cell in one
/// version and none in another. Blank detail cells in a version where the
/// choice existed remain explicit false values.
pub(crate) fn unavailable_versions(
    table: &Table,
    rows: &[usize],
    column: usize,
) -> Option<BTreeSet<String>> {
    version_column(table)?;
    let mut versions = BTreeSet::new();
    let mut populated = HashMap::<String, bool>::new();
    for &row in rows {
        let version = version_value(table, row);
        if version.is_empty() {
            continue;
        }
        versions.insert(version.clone());
        let present = !table.cell(row, column).trim().is_empty();
        populated
            .entry(version)
            .and_modify(|any| *any |= present)
            .or_insert(present);
    }
    if versions.len() < 2 || !populated.values().any(|present| *present) {
        return Some(BTreeSet::new());
    }
    Some(
        populated
            .into_iter()
            .filter_map(|(version, present)| (!present).then_some(version))
            .collect(),
    )
}

/// Finds a platform select-multiple detail column such as Kobo's
/// `symptoms/fever` or ODK's `symptoms__fever` spelling.
pub(crate) fn choice_detail_column(
    table: &Table,
    spec: &FormDatasetSpec,
    source: &str,
    code: &str,
) -> Option<usize> {
    let original = spec.fields.iter().find(|field| field.name == source)?;
    let source_name = if original.source_name.trim().is_empty() {
        source
    } else {
        original.source_name.as_str()
    };
    let prefixes: Vec<String> = if original.group_path.is_empty() {
        vec![String::new()]
    } else {
        vec![
            format!("{}/", original.group_path.join("/")),
            format!("{}-", original.group_path.join("-")),
            String::new(),
        ]
    };
    for prefix in prefixes {
        for separator in ["/", "-", "___", "__"] {
            let candidate = format!("{prefix}{source_name}{separator}{code}");
            if let Some(index) = table.find_column(&candidate) {
                return Some(index);
            }
        }
    }
    None
}
