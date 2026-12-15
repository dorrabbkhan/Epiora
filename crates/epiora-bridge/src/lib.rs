//! `epiora-bridge`: XLSForm and REDCap data-dictionary mapping plus
//! Kobo/ODK/REDCap export-file readers (v1.2 spec §6). No input may
//! panic; every failure is an [`ImportError`] whose `code()` is stable.

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

mod map_redcap;
mod map_redcap_record;
mod map_xls;
mod map_xls_select;
pub mod records;
pub mod redcap_dict;
mod report;
mod shapes;
mod tabular;
mod values;
mod xls_utils;
pub mod xlsform;
mod xlsform_labels;

use epiora_core::EngineError;

pub use report::{ImportReport, ReportEntry, ReportKind};
pub use shapes::{
    BridgeImport, ChoiceSpec, ExportFormat, FieldKind, FieldSpec, FormDatasetSpec, FormKind,
    FormSpec, Link, LinkKind, Platform, RecordKeySpec, RecordSource,
};

/// A bridge import failure with a stable machine-readable `code()`.
/// The v1.2 parse/mapping failures live in `EngineError` so the stable
/// code registry remains shared across crates.
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    /// An engine-classified bridge error.
    #[error(transparent)]
    Engine(#[from] EngineError),
}

impl ImportError {
    /// The stable machine-readable code for this error.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Engine(e) => e.code(),
        }
    }
}

pub(crate) fn xlsform_invalid(reason: impl Into<String>) -> ImportError {
    ImportError::Engine(EngineError::XlsformInvalid {
        reason: reason.into(),
    })
}

pub(crate) fn redcap_invalid(reason: impl Into<String>) -> ImportError {
    ImportError::Engine(EngineError::RedcapDictionaryInvalid {
        reason: reason.into(),
    })
}

/// Fuzz harness for `xlsform_any`: arbitrary bytes in, never a panic.
pub fn xlsform_any(data: &[u8]) {
    let _ = xlsform::parse(data);
}

/// Fuzz harness for `redcap_dict_any`: arbitrary bytes in, never a panic.
pub fn redcap_dict_any(data: &[u8]) {
    let _ = redcap_dict::parse(data);
}
