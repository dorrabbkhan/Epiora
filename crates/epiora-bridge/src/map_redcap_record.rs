//! REDCap record/system-column identity. Classic exports use
//! `record_id`; older exports can name the first dictionary field
//! differently, in which case the mapper canonicalises that column to
//! `record_id` while retaining its source metadata.

use crate::tabular::Table;
use crate::{redcap_invalid, FieldSpec, ImportError};

pub(crate) struct RedcapCtx {
    pub(crate) record_col: usize,
    pub(crate) record_source: String,
    pub(crate) event_col: Option<usize>,
    pub(crate) arm_col: Option<usize>,
    pub(crate) instrument_col: Option<usize>,
    pub(crate) instance_col: Option<usize>,
}

impl RedcapCtx {
    pub(crate) fn new(table: &Table, first_field: Option<&FieldSpec>) -> Result<Self, ImportError> {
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

    pub(crate) fn text<'a>(&self, table: &'a Table, row: usize, column: Option<usize>) -> &'a str {
        column.map_or("", |c| table.cell(row, c))
    }

    pub(crate) fn is_record_source(&self, field: &FieldSpec) -> bool {
        field.name == "record_id"
            || field.name == self.record_source
            || field.source_name == self.record_source
    }
}
