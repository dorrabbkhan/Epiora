//! Import-report types (v1.2 spec §6.2). The report is the audit trail
//! for everything the bridge could not map exactly — an export column
//! with no form field, a form field absent from the export, values
//! coerced to missing, shape changes and multi-version differences.

use serde::{Deserialize, Serialize};

/// A whole bridge import report.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportReport {
    /// Entries in the order the mapper emitted them.
    pub entries: Vec<ReportEntry>,
}

impl ImportReport {
    /// Appends one entry.
    pub(crate) fn push(
        &mut self,
        kind: ReportKind,
        dataset: impl Into<String>,
        item: impl Into<String>,
        message: impl Into<String>,
    ) {
        self.entries.push(ReportEntry {
            kind,
            dataset: dataset.into(),
            item: item.into(),
            message: message.into(),
        });
    }
}

/// One report entry. `item` is the column, field, sheet or versioned
/// field the entry concerns; `message` is human-readable detail.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReportEntry {
    /// The stable entry kind.
    pub kind: ReportKind,
    /// The dataset the entry concerns (`""` for a whole-file entry).
    pub dataset: String,
    /// The column, field or sheet the entry concerns.
    pub item: String,
    /// Human-readable detail.
    pub message: String,
}

/// The stable kinds of bridge report entries.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReportKind {
    /// An export column has no form field or generated field.
    UnmappedColumn,
    /// A form field has no matching export column.
    MissingField,
    /// An export sheet has no matching form dataset.
    UnmappedSheet,
    /// A field is present in the export but empty for every record of
    /// at least one form version while populated in another.
    VersionDifference,
    /// Non-missing source values did not fit their target type and
    /// became missing; the message carries the count.
    CoercedValues,
    /// A source column was renamed to the bridge's canonical key name.
    RenamedField,
    /// A linked-child or long-dataset shape was emitted.
    Shape,
}
