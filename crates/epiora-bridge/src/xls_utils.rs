//! XLS source-table helpers: key-column discovery, sheet matching,
//! repeat-parent linkage and multi-version difference reporting.

use crate::records::all_rows;
use crate::report::ReportKind;
use crate::tabular::Table;
use crate::{xlsform_invalid, FieldKind, FormDatasetSpec, ImportError, ImportReport, Platform};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) struct KeyColumn {
    pub(crate) canonical: String,
    pub(crate) source_column: usize,
    pub(crate) renamed_from: Option<String>,
}

pub(crate) fn key_column(platform: Platform, table: &Table) -> Result<KeyColumn, ImportError> {
    let candidates: &[&str] = match platform {
        Platform::Kobo => &["_uuid"],
        Platform::Odk => &["instanceID", "meta/instanceID", "meta_instanceID"],
        Platform::Redcap => &[],
    };
    for candidate in candidates {
        if let Some(column) = table.find_column(candidate) {
            let canonical = if platform == Platform::Odk {
                "instanceID"
            } else {
                "_uuid"
            };
            let found = table.headers.get(column).cloned().unwrap_or_default();
            return Ok(KeyColumn {
                canonical: canonical.to_string(),
                source_column: column,
                renamed_from: (found != canonical).then_some(found),
            });
        }
    }
    Err(xlsform_invalid(format!(
        "export root table has no {} record key column",
        candidates.first().unwrap_or(&"<unknown>")
    )))
}

pub(crate) fn table_index(tables: &[Table], name: &str, root: bool) -> Option<usize> {
    let wanted = normalise(name);
    let exact = tables
        .iter()
        .position(|t| normalise(&t.name) == wanted || normalise(final_segment(&t.name)) == wanted);
    exact.or(if root && !tables.is_empty() {
        Some(0)
    } else {
        None
    })
}

fn final_segment(s: &str) -> &str {
    s.rsplit(['/', '\\']).next().unwrap_or(s)
}

pub(crate) fn normalise(s: &str) -> String {
    s.trim().to_lowercase().replace(['/', '\\', '-', ' '], "_")
}

pub(crate) fn child_keys(
    table: &Table,
    parent_keys: &[String],
) -> Result<(Vec<String>, Vec<usize>), ImportError> {
    let rows = all_rows(table);
    for candidate in [
        "_parent_uuid",
        "_submission__uuid",
        "PARENT_KEY",
        "parent_key",
        "_parent_key",
    ] {
        if let Some(index) = table.find_column(candidate) {
            return Ok((table.column_values(index, &rows), vec![index]));
        }
    }
    if let Some(index) = table.find_column("_parent_index") {
        let mut keys = Vec::with_capacity(rows.len());
        for row in &rows {
            let raw = table.cell(*row, index);
            let key = raw
                .parse::<usize>()
                .ok()
                .and_then(|n| n.checked_sub(1))
                .and_then(|n| parent_keys.get(n))
                .cloned()
                .unwrap_or_default();
            keys.push(key);
        }
        return Ok((keys, vec![index]));
    }
    if rows.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    Err(xlsform_invalid(format!(
        "repeat table {} has no parent key column",
        table.name
    )))
}

pub(crate) fn version_report(
    table: &Table,
    spec: &FormDatasetSpec,
    rows: &[usize],
    report: &mut ImportReport,
) {
    let version_col = [
        "_version",
        "form_version",
        "FormVersion",
        "formversion",
        "version",
        "__version__",
    ]
    .iter()
    .find_map(|name| table.find_column(name));
    let Some(version_col) = version_col else {
        return;
    };
    let versions: BTreeSet<String> = rows
        .iter()
        .map(|&r| table.cell(r, version_col).to_string())
        .filter(|v| !v.is_empty())
        .collect();
    if versions.len() < 2 {
        return;
    }
    for field in spec.fields.iter().filter(|f| {
        matches!(
            f.kind,
            FieldKind::Scalar | FieldKind::SelectOne | FieldKind::SelectMultipleOriginal
        )
    }) {
        let Some(column) = table.find_column(&field.source_name) else {
            continue;
        };
        let mut populated = BTreeMap::new();
        for version in &versions {
            let any = rows.iter().any(|&r| {
                table.cell(r, version_col) == version && !table.cell(r, column).is_empty()
            });
            populated.insert(version.clone(), any);
        }
        let filled: Vec<&str> = populated
            .iter()
            .filter_map(|(v, any)| any.then_some(v.as_str()))
            .collect();
        let empty: Vec<&str> = populated
            .iter()
            .filter_map(|(v, any)| (!any).then_some(v.as_str()))
            .collect();
        if !filled.is_empty() && !empty.is_empty() {
            report.push(
                ReportKind::VersionDifference,
                &spec.name,
                &field.name,
                format!(
                    "field has values in {} but not {}",
                    filled.join(", "),
                    empty.join(", ")
                ),
            );
        }
    }
}
