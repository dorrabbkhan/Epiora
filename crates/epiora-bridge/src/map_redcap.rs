//! REDCap raw-export mapping. Classic projects are one dataset,
//! longitudinal/multi-arm projects stay long with event and arm system
//! columns, and rows carrying a repeat instrument or instance become
//! linked child datasets keyed by record + event (+ instance).

use crate::records::{
    all_rows, build_dataset, column_report_name, present_cells, system_field, ColumnBuild,
};
use crate::report::ReportKind;
use crate::tabular::{self, Table};
use crate::{
    redcap_invalid, BridgeImport, FieldKind, FieldSpec, FormSpec, ImportError, ImportReport, Link,
    LinkKind, RecordKeySpec, RecordSource,
};
use epiora_core::dataset::ValueType;
use std::collections::{BTreeMap, BTreeSet, HashSet};

pub(crate) fn map(form: &FormSpec, source: RecordSource) -> Result<BridgeImport, ImportError> {
    let RecordSource::RedcapRawCsv { bytes, .. } = source else {
        return Err(redcap_invalid("REDCap mapping needs a raw CSV export"));
    };
    let table = tabular::csv_table("redcap", &bytes)
        .map_err(|e| redcap_invalid(format!("raw export csv: {e}")))?;
    let fields = &form
        .datasets
        .first()
        .ok_or_else(|| redcap_invalid("dictionary has no root dataset"))?
        .fields;
    let ctx = RedcapCtx::new(&table, fields.first())?;
    let rows = all_rows(&table);
    let mut report = ImportReport::default();
    if ctx.record_source != "record_id" {
        report.push(
            ReportKind::RenamedField,
            "redcap",
            &ctx.record_source,
            "canonical REDCap record identifier renamed to record_id",
        );
    }
    let mut used = HashSet::new();

    let mut root_rows = Vec::new();
    let mut children: BTreeMap<(String, bool), Vec<usize>> = BTreeMap::new();
    for row in rows {
        let instrument = ctx.text(&table, row, ctx.instrument_col).to_string();
        let instance = ctx.text(&table, row, ctx.instance_col).to_string();
        if !instrument.is_empty() {
            children.entry((instrument, true)).or_default().push(row);
        } else if !instance.is_empty() {
            let event = ctx.text(&table, row, ctx.event_col).to_string();
            let name = if event.is_empty() {
                "repeating_event".to_string()
            } else {
                format!("{event}_repeating")
            };
            children.entry((name, false)).or_default().push(row);
        } else {
            root_rows.push(row);
        }
    }
    let repeat_forms: BTreeSet<String> = children
        .keys()
        .filter(|(_, instrument)| *instrument)
        .map(|(name, _)| name.clone())
        .collect();
    let nonrepeating_repeat_forms: BTreeSet<String> = repeat_forms
        .iter()
        .filter(|form_name| {
            fields
                .iter()
                .filter(|field| field.form.as_deref() == Some(form_name.as_str()))
                .any(|field| {
                    table.find_column(&field.source_name).is_some_and(|column| {
                        root_rows
                            .iter()
                            .any(|&row| !table.cell(row, column).is_empty())
                    })
                })
        })
        .cloned()
        .collect();
    let root_fields: Vec<&FieldSpec> = fields
        .iter()
        .filter(|f| {
            !ctx.is_record_source(f)
                && f.form.as_ref().is_none_or(|form_name| {
                    !repeat_forms.contains(form_name)
                        || nonrepeating_repeat_forms.contains(form_name)
                })
        })
        .collect();

    let mut datasets = Vec::new();
    let mut links = Vec::new();
    let root = redcap_dataset(
        "redcap",
        &root_rows,
        &root_fields,
        DatasetCtx {
            table: &table,
            redcap: &ctx,
            all_fields: fields,
        },
        &mut used,
        &mut report,
    )?;
    datasets.push(root);

    let parent_key = key_columns(ctx.event_col.is_some());
    for ((child_name, is_instrument), child_rows) in &children {
        let child_fields: Vec<&FieldSpec> = if *is_instrument {
            fields
                .iter()
                .filter(|f| {
                    !ctx.is_record_source(f) && f.form.as_deref() == Some(child_name.as_str())
                })
                .collect()
        } else {
            fields.iter().filter(|f| !ctx.is_record_source(f)).collect()
        };
        let child = redcap_dataset(
            child_name,
            child_rows,
            &child_fields,
            DatasetCtx {
                table: &table,
                redcap: &ctx,
                all_fields: fields,
            },
            &mut used,
            &mut report,
        )?;
        datasets.push(child);
        links.push(Link {
            parent: "redcap".to_string(),
            child: child_name.clone(),
            parent_key: parent_key.clone(),
            child_key: parent_key.clone(),
            kind: if *is_instrument {
                LinkKind::RepeatingInstrument
            } else {
                LinkKind::RepeatingEvent
            },
        });
        report.push(
            ReportKind::Shape,
            child_name,
            child_name,
            if *is_instrument {
                "repeating instrument emitted as a linked child dataset"
            } else {
                "repeating event emitted as a linked child dataset"
            },
        );
    }

    for (index, header) in table.headers.iter().enumerate() {
        if !used.contains(&index) {
            report.push(
                ReportKind::UnmappedColumn,
                "redcap",
                column_report_name(index, header),
                "raw export column has no dictionary field or system-field mapping",
            );
        }
    }

    Ok(BridgeImport {
        datasets,
        links,
        key: RecordKeySpec {
            record: "record_id".to_string(),
            event: ctx
                .event_col
                .is_some()
                .then(|| "redcap_event_name".to_string()),
            instance: ctx
                .instance_col
                .is_some()
                .then(|| "redcap_repeat_instance".to_string()),
        },
        report,
    })
}

struct RedcapCtx {
    record_col: usize,
    record_source: String,
    event_col: Option<usize>,
    arm_col: Option<usize>,
    instrument_col: Option<usize>,
    instance_col: Option<usize>,
}

impl RedcapCtx {
    fn new(table: &Table, first_field: Option<&FieldSpec>) -> Result<Self, ImportError> {
        let fallback = first_field
            .map(|field| {
                if field.source_name.is_empty() {
                    field.name.as_str()
                } else {
                    field.source_name.as_str()
                }
            })
            .ok_or_else(|| redcap_invalid("dictionary has no record identifier field"))?;
        let record_source = if table.find_column("record_id").is_some() {
            "record_id"
        } else {
            fallback
        };
        let record_col = table
            .find_column(record_source)
            .ok_or_else(|| redcap_invalid(format!("raw export has no {record_source} column")))?;
        Ok(Self {
            record_col,
            record_source: record_source.to_string(),
            event_col: table.find_column("redcap_event_name"),
            arm_col: table.find_column("redcap_arm"),
            instrument_col: table.find_column("redcap_repeat_instrument"),
            instance_col: table.find_column("redcap_repeat_instance"),
        })
    }

    fn text<'a>(&self, table: &'a Table, row: usize, column: Option<usize>) -> &'a str {
        column.map_or("", |c| table.cell(row, c))
    }

    fn is_record_source(&self, field: &FieldSpec) -> bool {
        field.name == "record_id"
            || field.name == self.record_source
            || field.source_name == self.record_source
    }
}

fn key_columns(has_event: bool) -> Vec<String> {
    let mut keys = vec!["record_id".to_string()];
    if has_event {
        keys.push("redcap_event_name".to_string());
    }
    keys
}

struct DatasetCtx<'a> {
    table: &'a Table,
    redcap: &'a RedcapCtx,
    all_fields: &'a [FieldSpec],
}

fn redcap_dataset(
    name: &str,
    rows: &[usize],
    fields: &[&FieldSpec],
    ctx: DatasetCtx<'_>,
    used: &mut HashSet<usize>,
    report: &mut ImportReport,
) -> Result<epiora_core::dataset::Dataset, ImportError> {
    let table = ctx.table;
    let redcap = ctx.redcap;
    used.insert(redcap.record_col);
    let source_header = table
        .headers
        .get(redcap.record_col)
        .ok_or_else(|| redcap_invalid("raw export record column index missing"))?;
    let source_field = ctx
        .all_fields
        .iter()
        .find(|field| field.name == *source_header || field.source_name == *source_header);
    let mut record_field = system_field("record_id", ValueType::Text);
    record_field.source_name = source_header.clone();
    if let Some(source) = source_field {
        record_field.label = source.label.clone();
        record_field.translations = source.translations.clone();
    }
    let mut columns = vec![ColumnBuild {
        field: record_field,
        cells: present_cells(table.column_values(redcap.record_col, rows)),
    }];
    if let Some(event_col) = redcap.event_col {
        used.insert(event_col);
        columns.push(ColumnBuild {
            field: system_field("redcap_event_name", ValueType::Text),
            cells: present_cells(table.column_values(event_col, rows)),
        });
        let cells = if let Some(arm_col) = redcap.arm_col {
            used.insert(arm_col);
            present_cells(table.column_values(arm_col, rows))
        } else {
            rows.iter()
                .map(|&r| Some(arm_from_event(table.cell(r, event_col))))
                .collect()
        };
        columns.push(ColumnBuild {
            field: system_field("redcap_arm", ValueType::Text),
            cells,
        });
    }
    let instruments: BTreeSet<String> = ctx
        .all_fields
        .iter()
        .filter_map(|field| field.form.clone())
        .collect();
    let mut emitted = HashSet::from([
        "record_id".to_string(),
        redcap.record_source.to_ascii_lowercase(),
    ]);
    if redcap.event_col.is_some() {
        emitted.insert("redcap_event_name".to_string());
        emitted.insert("redcap_arm".to_string());
    }
    for (index, header) in table.headers.iter().enumerate() {
        let key = header.to_ascii_lowercase();
        if emitted.contains(&key) || !is_redcap_system_column(header, &instruments) {
            continue;
        }
        emitted.insert(key);
        used.insert(index);
        columns.push(ColumnBuild {
            field: system_field(header, redcap_system_type(header)),
            cells: present_cells(table.column_values(index, rows)),
        });
    }
    for field in fields {
        let cells = redcap_field_cells(field, table, rows, ctx.all_fields, used);
        if cells.is_none() {
            report.push(
                ReportKind::MissingField,
                name,
                &field.name,
                "dictionary field has no matching raw export column",
            );
        }
        columns.push(ColumnBuild {
            field: (*field).clone(),
            cells: cells.unwrap_or_else(|| vec![None; rows.len()]),
        });
    }
    build_dataset(name, columns, report)
}

fn redcap_field_cells(
    field: &FieldSpec,
    table: &Table,
    rows: &[usize],
    all_fields: &[FieldSpec],
    used: &mut HashSet<usize>,
) -> Option<Vec<Option<String>>> {
    match field.kind {
        FieldKind::SelectMultipleOriginal => {
            let mut found = false;
            let mut cells = Vec::with_capacity(rows.len());
            let choice_fields: Vec<&FieldSpec> = all_fields
                .iter()
                .filter(|candidate| {
                    matches!(
                        &candidate.kind,
                        FieldKind::SelectMultipleChoice { source, .. } if source == &field.name
                    )
                })
                .collect();
            for &row in rows {
                let mut checked = Vec::new();
                for choice in &choice_fields {
                    let Some(column) = table.find_column(&choice.source_name) else {
                        continue;
                    };
                    found = true;
                    used.insert(column);
                    if truthy(table.cell(row, column)) {
                        if let FieldKind::SelectMultipleChoice { code, .. } = &choice.kind {
                            checked.push(code.clone());
                        }
                    }
                }
                cells.push(Some(checked.join(" ")));
            }
            found.then_some(cells)
        }
        _ => table.find_column(&field.source_name).map(|column| {
            used.insert(column);
            present_cells(table.column_values(column, rows))
        }),
    }
}

fn truthy(s: &str) -> bool {
    matches!(
        s.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "checked"
    )
}

fn arm_from_event(event: &str) -> String {
    if let Some(pos) = event.rfind("_arm_") {
        let suffix = event.get(pos + 1..).unwrap_or("");
        if !suffix.is_empty() {
            return suffix.to_string();
        }
    }
    String::new()
}
fn is_redcap_system_column(header: &str, instruments: &BTreeSet<String>) -> bool {
    let lower = header.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "redcap_event_name"
            | "redcap_arm"
            | "redcap_repeat_instrument"
            | "redcap_repeat_instance"
            | "redcap_data_access_group"
            | "redcap_survey_identifier"
    ) {
        return true;
    }
    instruments.iter().any(|instrument| {
        let instrument = instrument.to_ascii_lowercase();
        lower == format!("{instrument}_complete") || lower == format!("{instrument}_timestamp")
    })
}

fn redcap_system_type(header: &str) -> ValueType {
    let lower = header.to_ascii_lowercase();
    if lower.ends_with("_timestamp") {
        ValueType::DateTime
    } else if lower == "redcap_repeat_instance" || lower.ends_with("_complete") {
        ValueType::Integer
    } else {
        ValueType::Text
    }
}
