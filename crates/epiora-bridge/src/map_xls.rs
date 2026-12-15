//! Kobo/ODK export mapping. A root table maps through the XLSForm's
//! root dataset; repeat sheets or zip members become child datasets and
//! carry their parent record key under the canonical key column.

use crate::records::{
    all_rows, build_dataset, column_report_name, is_system_header, present_cells, system_field,
    ColumnBuild,
};
use crate::report::ReportKind;
use crate::tabular::{self, Table};
use crate::xls_utils::{
    child_table_index, derive_record_keys, field_column, key_column, parent_link_values,
    repeat_link, table_index, version_report,
};
use crate::xlsform::metadata_type;
use crate::{
    xlsform_invalid, BridgeImport, ExportFormat, FieldKind, FieldSpec, FormDatasetSpec, FormSpec,
    ImportError, ImportReport, Link, LinkKind, RecordKeySpec, RecordSource,
};
use epiora_core::dataset::ValueType;
use std::collections::{BTreeSet, HashMap, HashSet};

pub(crate) fn map(form: &FormSpec, source: RecordSource) -> Result<BridgeImport, ImportError> {
    let platform = source.platform();
    let format = source.format();
    let bytes = source.bytes();
    let tables = read_tables(format, bytes)?;
    let root_spec = form
        .datasets
        .iter()
        .find(|d| d.parent.is_none())
        .ok_or_else(|| xlsform_invalid("form has no root dataset"))?;
    let root_index = table_index(&tables, &root_spec.name, true)
        .ok_or_else(|| xlsform_invalid("export has no root data table"))?;
    let root_table = tables
        .get(root_index)
        .ok_or_else(|| xlsform_invalid("root table index missing"))?;
    let key = key_column(platform, root_table)?;

    let mut report = ImportReport::default();
    let rows = all_rows(root_table);
    let root_keys = root_table.column_values(key.source_column, &rows);
    let mut matched = BTreeSet::from([root_index]);
    let mut datasets = Vec::new();
    let mut links = Vec::new();

    if key.renamed_from.as_deref() != Some(key.canonical.as_str()) {
        if let Some(from) = &key.renamed_from {
            report.push(
                ReportKind::RenamedField,
                &root_spec.name,
                from,
                format!("renamed to canonical record key {}", key.canonical),
            );
        }
    }

    let root = map_xls_table(
        root_spec,
        root_table,
        &key.canonical,
        root_keys.clone(),
        &[key.source_column],
        &mut report,
    )?;
    datasets.push(root);
    version_report(root_table, root_spec, &rows, &mut report);

    let mut dataset_tables = HashMap::from([(root_spec.name.clone(), root_index)]);
    let mut dataset_record_keys = HashMap::from([(root_spec.name.clone(), root_keys)]);
    for child_spec in form.datasets.iter().filter(|d| d.parent.is_some()) {
        let Some(child_index) = child_table_index(&tables, &child_spec.name, &root_spec.name)
        else {
            report.push(
                ReportKind::MissingField,
                &child_spec.name,
                &child_spec.name,
                "repeat group has no matching export sheet or csv member",
            );
            continue;
        };
        matched.insert(child_index);
        let child_table = tables
            .get(child_index)
            .ok_or_else(|| xlsform_invalid("child table index missing"))?;
        let parent_name = child_spec
            .parent
            .as_deref()
            .ok_or_else(|| xlsform_invalid("repeat dataset has no parent"))?;
        let parent_index = dataset_tables.get(parent_name).copied().ok_or_else(|| {
            xlsform_invalid(format!("repeat parent table {parent_name} is missing"))
        })?;
        let parent_table = tables
            .get(parent_index)
            .ok_or_else(|| xlsform_invalid("parent table index missing"))?;
        let repeat = repeat_link(child_table, parent_table, platform)?;
        let parent_record_keys = dataset_record_keys
            .get(parent_name)
            .cloned()
            .ok_or_else(|| xlsform_invalid("repeat parent record keys missing"))?;
        let parent_keys = parent_link_values(
            parent_table,
            &repeat.parent_key,
            &key.canonical,
            &parent_record_keys,
        )?;
        let child_record_keys =
            derive_record_keys(&repeat.key_values, &parent_keys, &parent_record_keys);
        let child = map_xls_table(
            child_spec,
            child_table,
            &key.canonical,
            child_record_keys.clone(),
            &repeat.helper_columns,
            &mut report,
        )?;
        datasets.push(child);
        dataset_tables.insert(child_spec.name.clone(), child_index);
        dataset_record_keys.insert(child_spec.name.clone(), child_record_keys);
        links.push(Link {
            parent: parent_name.to_string(),
            child: child_spec.name.clone(),
            parent_key: vec![repeat.parent_key],
            child_key: vec![repeat.child_key],
            kind: LinkKind::RepeatGroup,
        });
        report.push(
            ReportKind::Shape,
            &child_spec.name,
            &child_spec.name,
            "repeat group emitted as a linked child dataset",
        );
    }

    for (index, table) in tables.iter().enumerate() {
        if matched.contains(&index) || table.headers.is_empty() {
            continue;
        }
        report.push(
            ReportKind::UnmappedSheet,
            "",
            &table.name,
            "sheet or csv member has no matching form dataset",
        );
        for (index, header) in table.headers.iter().enumerate() {
            report.push(
                ReportKind::UnmappedColumn,
                &table.name,
                column_report_name(index, header),
                "column is in an unmapped sheet",
            );
        }
    }

    Ok(BridgeImport {
        datasets,
        links,
        key: RecordKeySpec {
            record: key.canonical,
            event: None,
            instance: None,
        },
        report,
    })
}

fn read_tables(format: ExportFormat, bytes: &[u8]) -> Result<Vec<Table>, ImportError> {
    match format {
        ExportFormat::Xlsx => {
            tabular::xlsx_tables(bytes).map_err(|e| xlsform_invalid(format!("xlsx export: {e}")))
        }
        ExportFormat::Csv => tabular::csv_table("export", bytes)
            .map(|t| vec![t])
            .map_err(|e| xlsform_invalid(format!("csv export: {e}"))),
        ExportFormat::Zip => {
            tabular::zip_tables(bytes).map_err(|e| xlsform_invalid(format!("zip export: {e}")))
        }
    }
}

fn map_xls_table(
    spec: &FormDatasetSpec,
    table: &Table,
    key_name: &str,
    key_values: Vec<String>,
    key_helper_columns: &[usize],
    report: &mut ImportReport,
) -> Result<epiora_core::dataset::Dataset, ImportError> {
    let rows = all_rows(table);
    let mut used: HashSet<usize> = key_helper_columns.iter().copied().collect();
    if key_values.len() != rows.len() {
        return Err(xlsform_invalid(format!(
            "record key count {} does not match row count {} in {}",
            key_values.len(),
            rows.len(),
            table.name
        )));
    }
    let mut columns = vec![ColumnBuild {
        field: system_field(key_name, ValueType::Text),
        cells: present_cells(key_values),
    }];

    for (index, header) in table.headers.iter().enumerate() {
        if header == key_name || !is_system_header(header) {
            continue;
        }
        if spec
            .fields
            .iter()
            .any(|field| field_column(table, field) == Some(index))
        {
            continue;
        }
        used.insert(index);
        columns.push(ColumnBuild {
            field: system_field(header, system_type(header)),
            cells: present_cells(table.column_values(index, &rows)),
        });
    }

    let mut multiples: HashMap<String, (Vec<Option<String>>, bool)> = HashMap::new();
    for field in spec
        .fields
        .iter()
        .filter(|f| f.kind == FieldKind::SelectMultipleOriginal)
    {
        let (cells, found) = source_cells(field, table, &rows, &mut used);
        if !found {
            report.push(
                ReportKind::MissingField,
                &spec.name,
                &field.name,
                "select_multiple source column is absent",
            );
        }
        multiples.insert(field.name.clone(), (cells, found));
    }

    for field in &spec.fields {
        let cells = match field.kind {
            FieldKind::SelectMultipleOriginal => multiples
                .get(&field.name)
                .map(|(cells, _)| cells.clone())
                .unwrap_or_else(|| vec![None; rows.len()]),
            FieldKind::SelectMultipleChoice {
                ref source,
                ref code,
            } => {
                let (original, found) = multiples
                    .get(source)
                    .cloned()
                    .unwrap_or_else(|| (vec![None; rows.len()], false));
                let detail = choice_detail_column(table, spec, source, code);
                if let Some(index) = detail {
                    used.insert(index);
                }
                let unavailable = detail
                    .and_then(|index| unavailable_versions(table, &rows, index))
                    .unwrap_or_default();
                original
                    .iter()
                    .enumerate()
                    .map(|(row, raw)| {
                        if !found || unavailable.contains(version_value(table, row).as_str()) {
                            None
                        } else if let Some(index) = detail {
                            let detail = table.cell(row, index).trim().to_ascii_lowercase();
                            let selected =
                                matches!(detail.as_str(), "1" | "true" | "yes" | "checked");
                            Some(if selected { "true" } else { "false" }.to_string())
                        } else {
                            let selected = raw
                                .as_deref()
                                .unwrap_or("")
                                .split_whitespace()
                                .any(|part| part == code);
                            Some(if selected { "true" } else { "false" }.to_string())
                        }
                    })
                    .collect()
            }
            FieldKind::Scalar | FieldKind::SelectOne | FieldKind::System => {
                let (cells, found) = source_cells(field, table, &rows, &mut used);
                if !found {
                    report.push(
                        ReportKind::MissingField,
                        &spec.name,
                        &field.name,
                        "form field has no matching export column",
                    );
                }
                cells
            }
        };
        columns.push(ColumnBuild {
            field: field.clone(),
            cells,
        });
    }

    for (index, header) in table.headers.iter().enumerate() {
        if !used.contains(&index) {
            report.push(
                ReportKind::UnmappedColumn,
                &spec.name,
                column_report_name(index, header),
                "export column has no form field or system-field mapping",
            );
        }
    }
    build_dataset(&spec.name, columns, report)
}

fn system_type(header: &str) -> ValueType {
    let lower = header.to_ascii_lowercase();
    if let Some(value_type) = metadata_type(&lower) {
        return value_type;
    }
    if lower.contains("time") || lower == "submissiondate" || lower.ends_with("timestamp") {
        ValueType::DateTime
    } else if matches!(
        lower.as_str(),
        "_id"
            | "_index"
            | "_parent_index"
            | "attachmentspresent"
            | "attachmentsexpected"
            | "edits"
            | "redcap_repeat_instance"
    ) {
        ValueType::Integer
    } else {
        ValueType::Text
    }
}

fn source_cells(
    field: &FieldSpec,
    table: &Table,
    rows: &[usize],
    used: &mut HashSet<usize>,
) -> (Vec<Option<String>>, bool) {
    if let Some(index) = field_column(table, field) {
        used.insert(index);
        (present_cells(table.column_values(index, rows)), true)
    } else {
        (vec![None; rows.len()], false)
    }
}

fn version_column(table: &Table) -> Option<usize> {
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

fn version_value(table: &Table, row: usize) -> String {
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
fn unavailable_versions(table: &Table, rows: &[usize], column: usize) -> Option<BTreeSet<String>> {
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
fn choice_detail_column(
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
