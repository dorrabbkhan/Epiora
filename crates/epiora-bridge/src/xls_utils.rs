//! XLS source-table helpers: key-column discovery, sheet matching,
//! repeat-parent linkage and multi-version difference reporting.

use crate::records::all_rows;
use crate::report::ReportKind;
use crate::tabular::Table;
use crate::{
    xlsform_invalid, FieldKind, FieldSpec, FormDatasetSpec, ImportError, ImportReport, Platform,
};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) struct KeyColumn {
    pub(crate) canonical: String,
    pub(crate) source_column: usize,
    pub(crate) renamed_from: Option<String>,
}

/// How one repeat table joins to its immediate parent table. `key_values`
/// are the child rows' foreign-key values in table row order.
pub(crate) struct RepeatLink {
    pub(crate) parent_key: String,
    pub(crate) child_key: String,
    pub(crate) key_values: Vec<String>,
    pub(crate) helper_columns: Vec<usize>,
}

pub(crate) fn key_column(platform: Platform, table: &Table) -> Result<KeyColumn, ImportError> {
    let candidates: &[&str] = match platform {
        Platform::Kobo => &["_uuid"],
        Platform::Odk => &["instanceID", "meta/instanceID", "meta_instanceID", "KEY"],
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

/// Finds a repeat table, including ODK Central's
/// `<form id>-<repeat name>.csv` member names.
pub(crate) fn child_table_index(tables: &[Table], name: &str, root_name: &str) -> Option<usize> {
    table_index(tables, name, false).or_else(|| {
        let prefixed = format!("{}_{}", normalise(root_name), normalise(name));
        tables
            .iter()
            .position(|t| normalise(final_segment(&t.name)) == prefixed)
    })
}

/// Finds the export column for a form field. Bare names win for backwards
/// compatibility; otherwise a field's XLSForm group path matches both
/// Kobo's `group/name` and ODK Central's `group-name` header spellings.
pub(crate) fn field_column(table: &Table, field: &FieldSpec) -> Option<usize> {
    if let Some(index) = table.find_column(&field.source_name) {
        return Some(index);
    }
    if field.group_path.is_empty() || field.source_name.trim().is_empty() {
        return None;
    }
    let slash = format!("{}/{}", field.group_path.join("/"), field.source_name);
    let dash = format!("{}-{}", field.group_path.join("-"), field.source_name);
    for candidate in [&slash, &dash] {
        if let Some(index) = table.headers.iter().position(|h| h == candidate) {
            return Some(index);
        }
    }
    let wanted = normalise(&slash);
    table.headers.iter().position(|h| normalise(h) == wanted)
}

fn final_segment(s: &str) -> &str {
    s.rsplit(['/', '\\']).next().unwrap_or(s)
}

pub(crate) fn normalise(s: &str) -> String {
    s.trim().to_lowercase().replace(['/', '\\', '-', ' '], "_")
}

pub(crate) fn repeat_link(
    table: &Table,
    parent_table: &Table,
    platform: Platform,
) -> Result<RepeatLink, ImportError> {
    let rows = all_rows(table);
    if platform == Platform::Odk {
        if let Some(index) = table.find_column("PARENT_KEY") {
            let parent_key =
                parent_header(parent_table, "KEY").unwrap_or_else(|| "instanceID".to_string());
            return Ok(link(table, parent_key, index, &rows));
        }
    }
    if let Some(index) = table.find_column("_parent_index") {
        let parent_key = parent_header(parent_table, "_index").ok_or_else(|| {
            xlsform_invalid(format!(
                "parent table {} has no _index column for {}",
                parent_table.name, table.name
            ))
        })?;
        return Ok(link(table, parent_key, index, &rows));
    }
    for candidate in ["_parent_uuid", "_submission__uuid", "_parent_key"] {
        if let Some(index) = table.find_column(candidate) {
            return Ok(link(table, "_uuid".to_string(), index, &rows));
        }
    }
    if rows.is_empty() {
        let (parent_key, child_key) = match platform {
            Platform::Odk => ("KEY", "PARENT_KEY"),
            _ => ("_uuid", "_parent_uuid"),
        };
        return Ok(RepeatLink {
            parent_key: parent_key.to_string(),
            child_key: child_key.to_string(),
            key_values: Vec::new(),
            helper_columns: Vec::new(),
        });
    }
    Err(xlsform_invalid(format!(
        "repeat table {} has no parent key column",
        table.name
    )))
}

/// The values of the parent column a repeat link names. The canonical
/// record key is synthesized rather than re-read from its raw alias.
pub(crate) fn parent_link_values(
    table: &Table,
    key_name: &str,
    canonical_name: &str,
    canonical_values: &[String],
) -> Result<Vec<String>, ImportError> {
    if key_name == canonical_name {
        return Ok(canonical_values.to_vec());
    }
    let rows = all_rows(table);
    let column = table.find_column(key_name).ok_or_else(|| {
        xlsform_invalid(format!(
            "parent table {} has no link key column {}",
            table.name, key_name
        ))
    })?;
    Ok(table.column_values(column, &rows))
}

/// Carries the root record key down a repeat hierarchy: child foreign-key
/// values first find their immediate parent row, then inherit that row's
/// already-resolved root record key.
pub(crate) fn derive_record_keys(
    child_foreign_keys: &[String],
    parent_link_keys: &[String],
    parent_record_keys: &[String],
) -> Vec<String> {
    let mut by_link_key = BTreeMap::new();
    for (link_key, record_key) in parent_link_keys.iter().zip(parent_record_keys.iter()) {
        by_link_key
            .entry(link_key.as_str())
            .or_insert(record_key.as_str());
    }
    child_foreign_keys
        .iter()
        .map(|key| {
            by_link_key
                .get(key.as_str())
                .copied()
                .unwrap_or("")
                .to_string()
        })
        .collect()
}

fn parent_header(table: &Table, name: &str) -> Option<String> {
    table
        .find_column(name)
        .and_then(|index| table.headers.get(index).cloned())
}

fn link(table: &Table, parent_key: String, child_column: usize, rows: &[usize]) -> RepeatLink {
    RepeatLink {
        parent_key,
        child_key: table.headers.get(child_column).cloned().unwrap_or_default(),
        key_values: table.column_values(child_column, rows),
        helper_columns: vec![child_column],
    }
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
        let Some(column) = field_column(table, field) else {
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
