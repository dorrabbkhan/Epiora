//! The bridge's shared shapes: form metadata, export-file source,
//! record-key specification, composite dataset links and the final
//! [`BridgeImport`].

use epiora_core::dataset::{Dataset, ValueType};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Which collection platform produced an export.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Platform {
    /// KoboToolbox.
    Kobo,
    /// ODK Central.
    Odk,
    /// REDCap.
    Redcap,
}

/// The export container kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportFormat {
    /// One workbook, with repeat sheets where the platform writes them.
    Xlsx,
    /// One flat CSV file.
    Csv,
    /// A zip of CSV files, one per table or repeat group.
    Zip,
}

/// A source export file. API pulling is Task 17; this type carries
/// only bytes the caller has already read.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RecordSource {
    /// A Kobo XLSX export.
    KoboXlsx { name: String, bytes: Vec<u8> },
    /// A Kobo CSV export.
    KoboCsv { name: String, bytes: Vec<u8> },
    /// A Kobo zip export.
    KoboZip { name: String, bytes: Vec<u8> },
    /// An ODK XLSX export.
    OdkXlsx { name: String, bytes: Vec<u8> },
    /// An ODK CSV export.
    OdkCsv { name: String, bytes: Vec<u8> },
    /// An ODK zip export.
    OdkZip { name: String, bytes: Vec<u8> },
    /// A REDCap raw CSV export.
    RedcapRawCsv { name: String, bytes: Vec<u8> },
}

impl RecordSource {
    /// The platform that produced the export.
    pub fn platform(&self) -> Platform {
        match self {
            Self::KoboXlsx { .. } | Self::KoboCsv { .. } | Self::KoboZip { .. } => Platform::Kobo,
            Self::OdkXlsx { .. } | Self::OdkCsv { .. } | Self::OdkZip { .. } => Platform::Odk,
            Self::RedcapRawCsv { .. } => Platform::Redcap,
        }
    }

    /// The export container kind.
    pub fn format(&self) -> ExportFormat {
        match self {
            Self::KoboXlsx { .. } | Self::OdkXlsx { .. } => ExportFormat::Xlsx,
            Self::KoboCsv { .. } | Self::OdkCsv { .. } | Self::RedcapRawCsv { .. } => {
                ExportFormat::Csv
            }
            Self::KoboZip { .. } | Self::OdkZip { .. } => ExportFormat::Zip,
        }
    }

    /// The caller-supplied file name (diagnostics only).
    pub fn name(&self) -> &str {
        match self {
            Self::KoboXlsx { name, .. }
            | Self::KoboCsv { name, .. }
            | Self::KoboZip { name, .. }
            | Self::OdkXlsx { name, .. }
            | Self::OdkCsv { name, .. }
            | Self::OdkZip { name, .. }
            | Self::RedcapRawCsv { name, .. } => name,
        }
    }

    /// The export bytes.
    pub fn bytes(&self) -> &[u8] {
        match self {
            Self::KoboXlsx { bytes, .. }
            | Self::KoboCsv { bytes, .. }
            | Self::KoboZip { bytes, .. }
            | Self::OdkXlsx { bytes, .. }
            | Self::OdkCsv { bytes, .. }
            | Self::OdkZip { bytes, .. }
            | Self::RedcapRawCsv { bytes, .. } => bytes,
        }
    }
}

/// Which form-definition format a [`FormSpec`] came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FormKind {
    /// XLSForm (Kobo/ODK).
    XlsForm,
    /// REDCap data dictionary.
    RedcapDictionary,
}

/// Parsed form metadata. XLSForm repeat groups appear as child entries
/// in `datasets`; REDCap instruments stay in one flat dictionary-level
/// dataset because whether an instrument repeats is known only from the
/// export rows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FormSpec {
    /// The source format.
    pub kind: FormKind,
    /// The form or project name (`form_id` for XLSForm, `redcap` for a
    /// REDCap dictionary).
    pub name: String,
    /// The form version declared by XLSForm settings, when present.
    pub version: Option<String>,
    /// Root and (for XLSForm repeats) child form datasets.
    pub datasets: Vec<FormDatasetSpec>,
}

/// One form-level dataset shape.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FormDatasetSpec {
    /// Dataset name.
    pub name: String,
    /// Parent dataset name for an XLSForm repeat group.
    pub parent: Option<String>,
    /// Fields in form order, including generated yes/no fields for
    /// select-multiple choices.
    pub fields: Vec<FieldSpec>,
}

/// One choice of a select field or REDCap choice list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChoiceSpec {
    /// The stored choice code.
    pub code: String,
    /// The default-language or REDCap label.
    pub label: String,
    /// Non-default language labels, keyed by ISO/language tag.
    #[serde(default)]
    pub translations: BTreeMap<String, String>,
}

/// What a field represents in the source and output.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FieldKind {
    /// An ordinary scalar field.
    Scalar,
    /// A single-choice coded field.
    SelectOne,
    /// The original combined text of a multiple-choice field.
    SelectMultipleOriginal,
    /// One yes/no column generated for a choice of `source`.
    SelectMultipleChoice { source: String, code: String },
    /// A platform system column.
    System,
}

/// Field metadata carried from the form definition.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FieldSpec {
    /// Output field name.
    pub name: String,
    /// Column name in the export (`""` for a synthesized field).
    pub source_name: String,
    /// XLSForm group names containing the field, outermost first.
    #[serde(default)]
    pub group_path: Vec<String>,
    /// Target Epiora type.
    pub value_type: ValueType,
    /// Default-language label/question text.
    pub label: Option<String>,
    /// Non-default language labels, keyed by ISO/language tag.
    #[serde(default)]
    pub translations: BTreeMap<String, String>,
    /// Choice codes and labels for coded fields.
    #[serde(default)]
    pub choices: Vec<ChoiceSpec>,
    /// Scalar/generated/system role.
    pub kind: FieldKind,
    /// REDCap instrument (`form_name`) this field belongs to.
    pub form: Option<String>,
    /// The source type spellings (`select_multiple …`, `checkbox`,
    /// `text` and so on), retained for metadata and reports.
    pub source_type: String,
    /// REDCap text validation (`date_mdy`, `number`, …), when present.
    pub validation: Option<String>,
    /// Whether this is a platform system field.
    pub system: bool,
}

/// The record-key rule a re-import diff uses. REDCap composes record,
/// event and instance; Kobo/ODK use only `record` at the parent level.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordKeySpec {
    /// Record id column.
    pub record: String,
    /// Event column (REDCap longitudinal), when present.
    pub event: Option<String>,
    /// Repeat instance column, when present.
    pub instance: Option<String>,
}

/// A link between parent and child datasets. Keys are vectors because
/// REDCap links are composite (record + event); Kobo/ODK links have one
/// element.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    /// Parent dataset name.
    pub parent: String,
    /// Child dataset name.
    pub child: String,
    /// Parent key columns.
    pub parent_key: Vec<String>,
    /// Matching child key columns.
    pub child_key: Vec<String>,
    /// What shape the link represents.
    pub kind: LinkKind,
}

/// The kind of a bridge dataset link.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    /// XLSForm repeat group.
    RepeatGroup,
    /// REDCap repeating instrument.
    RepeatingInstrument,
    /// REDCap repeating event.
    RepeatingEvent,
}

/// The mapper's output: typed datasets, their links, the record-key
/// specification and the import report.
#[derive(Clone, Debug)]
pub struct BridgeImport {
    /// Datasets in parent-before-child order.
    pub datasets: Vec<Dataset>,
    /// Dataset links.
    pub links: Vec<Link>,
    /// Re-import key specification.
    pub key: RecordKeySpec,
    /// Everything unmapped, missing, coerced or shape-changing.
    pub report: crate::ImportReport,
}
