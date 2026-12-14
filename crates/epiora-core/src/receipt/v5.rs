//! Receipt v5 (v1.2 spec §4.6): a dataset-backed receipt for a
//! tool-layer result computed from named files. It is the v4 receipt
//! shape plus a canonical `source` block; sealing covers that block.

use super::{
    canonical_sha256_hex, DatasetStamp, EngineStamp, ProjectStamp, Receipt, ValidationEntry,
    WorkingViewStamp,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

/// Receipt schema version for tool-layer results from file sources.
pub const RECEIPT_VERSION_FILE_SOURCE: u64 = 5;

/// One file–dataset edge behind a file-source receipt: these file
/// bytes contributed to the imported dataset named by `dataset_hash`.
/// A file contributing to several datasets appears once per dataset;
/// a metadata-only companion carries the hash of each dataset it
/// shaped, never a synthetic or null hash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct SourceFile {
    /// File name as the user or client named it, without directories.
    pub name: String,
    /// File size in bytes.
    pub size: u64,
    /// SHA-256 of the file's bytes, lowercase hex.
    pub sha256: String,
    /// Content hash of the imported dataset this edge contributed to.
    pub dataset_hash: String,
}

/// Receipt v5: every dataset-backed field of receipt v4, plus the
/// source files the tool layer imported. Calculator receipts stay v3;
/// they have no file source.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct ReceiptV5 {
    /// Always 5.
    pub receipt_version: u64,
    /// The project the run belongs to, when the tool session has one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<ProjectStamp>,
    /// The input dataset stamp.
    pub dataset: DatasetStamp,
    /// The working-view stamp when cleaning commands produced the input.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub working_view: Option<WorkingViewStamp>,
    /// Procedure or structured tool command that produced the result.
    pub procedure: String,
    /// Canonical options, every default filled in.
    pub options: Value,
    /// Engine stamp.
    pub engine: EngineStamp,
    /// Registry coverage of every emitted statistic.
    pub validation: Vec<ValidationEntry>,
    /// Excluded records per used variable.
    pub exclusions: BTreeMap<String, u64>,
    /// The caller's `RunContext.timestamp`.
    pub timestamp: String,
    /// Ordered file–dataset edges for every imported source dataset
    /// used to materialize this receipt's input.
    pub source: Vec<SourceFile>,
    /// SHA-256 hex of the canonical JSON with this key omitted.
    pub receipt_sha256: String,
}

impl ReceiptV5 {
    /// Converts a dataset-backed v1/v2/v4 receipt into a sealed v5
    /// receipt. Calculator receipts (v3) have no dataset and return
    /// `None`, as does an empty source list: either shape is not a
    /// file-source receipt.
    pub fn from_receipt(receipt: Receipt, source: Vec<SourceFile>) -> Option<ReceiptV5> {
        if receipt.calculator.is_some() || source.is_empty() {
            return None;
        }
        let dataset = receipt.dataset?;
        let mut v5 = ReceiptV5 {
            receipt_version: RECEIPT_VERSION_FILE_SOURCE,
            project: receipt.project,
            dataset,
            working_view: receipt.working_view,
            procedure: receipt.procedure,
            options: receipt.options,
            engine: receipt.engine,
            validation: receipt.validation,
            exclusions: receipt.exclusions,
            timestamp: receipt.timestamp,
            source,
            receipt_sha256: String::new(),
        };
        v5.receipt_sha256 = v5.sha256_hex();
        Some(v5)
    }

    /// SHA-256 hex of the canonical JSON with `receipt_sha256` omitted.
    /// Because `source` is an ordinary field, the seal covers it.
    pub fn sha256_hex(&self) -> String {
        let mut value = match serde_json::to_value(self) {
            Ok(v) => v,
            Err(_) => return String::new(),
        };
        if let Value::Object(m) = &mut value {
            m.remove("receipt_sha256");
        }
        canonical_sha256_hex(&value)
    }
}
