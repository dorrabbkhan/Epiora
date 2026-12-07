//! Export-record mapping entry point and the dataset-building helpers
//! shared by the XLSForm and REDCap mappers.

use crate::report::ReportKind;
use crate::values;
use crate::{
    map_redcap, map_xls, redcap_invalid, xlsform_invalid, BridgeImport, FieldKind, FieldSpec,
    FormKind, FormSpec, ImportError, RecordSource, ReportEntry,
};
use epiora_core::dataset::{Column, ColumnMeta, Dataset, LabelSet, Value, ValueType};
use std::collections::BTreeMap;

/// Maps a Kobo/ODK XLSX/CSV/ZIP export or a REDCap raw CSV through its
/// parsed form metadata.
pub fn map(form: &FormSpec, source: RecordSource) -> Result<BridgeImport, ImportError> {
    match form.kind {
        FormKind::XlsForm => {
            if matches!(source, RecordSource::RedcapRawCsv { .. }) {
                return Err(xlsform_invalid(
                    "a REDCap raw CSV cannot be mapped through an XLSForm",
                ));
            }
            map_xls::map(form, source)
        }
        FormKind::RedcapDictionary => {
            if !matches!(source, RecordSource::RedcapRawCsv { .. }) {
                return Err(redcap_invalid(
                    "a Kobo/ODK export cannot be mapped through a REDCap dictionary",
                ));
            }
            map_redcap::map(form, source)
        }
    }
}

/// One output column before conversion: field metadata plus raw text in
/// row order.
pub(crate) struct ColumnBuild {
    pub(crate) field: FieldSpec,
    pub(crate) cells: Vec<Option<String>>,
}

/// Builds a validated [`Dataset`] and the label sets/metadata belonging
/// to it. Type failures are counted in the report, never emitted as
/// partial values.
pub(crate) fn build_dataset(
    name: &str,
    columns: Vec<ColumnBuild>,
    report: &mut crate::ImportReport,
) -> Result<Dataset, ImportError> {
    let mut out = Vec::with_capacity(columns.len());
    let mut meta = Vec::with_capacity(columns.len());
    let mut label_sets = BTreeMap::new();
    for column in columns {
        let (data, invalid) = values::column_data(&column.cells, &column.field);
        if invalid > 0 {
            report.push(
                ReportKind::CoercedValues,
                name,
                &column.field.name,
                format!("{invalid} non-missing values did not fit the target type"),
            );
        }
        let mut label_set = None;
        if column.field.kind == FieldKind::SelectOne && !column.field.choices.is_empty() {
            let id = format!("{name}.{}.labels", column.field.name);
            let entries = column
                .field
                .choices
                .iter()
                .filter_map(|choice| {
                    choice_value(&choice.code, column.field.value_type)
                        .map(|value| (value, choice.label.clone()))
                })
                .collect();
            label_sets.insert(
                id.clone(),
                LabelSet {
                    id: id.clone(),
                    entries,
                },
            );
            label_set = Some(id);
        }
        meta.push(ColumnMeta {
            prompt: column.field.label.clone(),
            legacy_type: Some(if column.field.system {
                "system".to_string()
            } else {
                column.field.source_type.clone()
            }),
            legacy_name: if column.field.source_name.is_empty()
                || column.field.source_name == column.field.name
            {
                None
            } else {
                Some(column.field.source_name.clone())
            },
            label_set,
        });
        out.push(Column {
            name: column.field.name.clone(),
            data,
        });
    }
    Ok(Dataset::new(name, 1, out)?.with_meta(meta, label_sets)?)
}

fn choice_value(code: &str, ty: ValueType) -> Option<Value> {
    match ty {
        ValueType::Integer => code.parse::<i64>().ok().map(Value::Integer),
        ValueType::Text => Some(Value::Text(code.to_string())),
        _ => None,
    }
}

/// Metadata for a platform system column.
pub(crate) fn system_field(name: &str, value_type: ValueType) -> FieldSpec {
    FieldSpec {
        name: name.to_string(),
        source_name: name.to_string(),
        group_path: Vec::new(),
        value_type,
        label: Some(name.to_string()),
        translations: BTreeMap::new(),
        choices: Vec::new(),
        kind: FieldKind::System,
        form: None,
        source_type: "system".to_string(),
        validation: None,
        system: true,
    }
}

/// Whether an export header is a platform system column worth keeping
/// even when the form definition does not declare it.
pub(crate) fn is_system_header(header: &str) -> bool {
    let normalised = header
        .trim()
        .to_lowercase()
        .replace(['/', '\\', '-', ' '], "_");
    header.starts_with('_')
        || matches!(
            normalised.as_str(),
            "instanceid"
                | "meta_instanceid"
                | "rootuuid"
                | "meta_rootuuid"
                | "key"
                | "parent_key"
                | "start"
                | "end"
                | "today"
                | "deviceid"
                | "subscriberid"
                | "simserial"
                | "phonenumber"
                | "username"
                | "submissiondate"
                | "submitterid"
                | "submittername"
                | "attachmentspresent"
                | "attachmentsexpected"
                | "reviewstate"
                | "status"
                | "formversion"
                | "edits"
                | "redcap_event_name"
                | "redcap_arm"
                | "redcap_repeat_instrument"
                | "redcap_repeat_instance"
                | "redcap_data_access_group"
                | "redcap_survey_identifier"
        )
}

/// Every row index of a table.
pub(crate) fn all_rows(table: &crate::tabular::Table) -> Vec<usize> {
    (0..table.rows.len()).collect()
}

/// Report entries whose kind and item match, used only inside the
/// mapper's own consistency checks.
#[allow(dead_code)]
pub(crate) fn entries<'a>(
    report: &'a [ReportEntry],
    kind: ReportKind,
    item: &str,
) -> Vec<&'a ReportEntry> {
    report
        .iter()
        .filter(|entry| entry.kind == kind && entry.item == item)
        .collect()
}

/// Raw table strings as optional cells. An empty string stays `Some`
/// here — it means the column existed and the cell was blank — while a
/// structurally absent field is represented by `None` by the mapper.
pub(crate) fn present_cells(values: Vec<String>) -> Vec<Option<String>> {
    values.into_iter().map(Some).collect()
}

pub(crate) fn column_report_name(index: usize, header: &str) -> String {
    if header.trim().is_empty() {
        format!("column_{}", index + 1)
    } else {
        header.to_string()
    }
}
