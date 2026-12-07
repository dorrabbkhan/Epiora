//! epiora-bridge-wasm: the browser binding for `epiora-bridge` (v1.2
//! spec §6). Type conversion only — no mapping logic. `mapRecords`
//! returns canonical dataset snapshots rather than copying every row
//! into JS values; the worker can persist those bytes directly.

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use epiora_bridge::{records, redcap_dict, xlsform, ImportError, RecordSource};
use epiora_bridge::{BridgeImport, FormSpec};
use epiora_core::dataset::ValueType;
use js_sys::{Error, Reflect};
use serde::de::DeserializeOwned;
use serde::Serialize;
use wasm_bindgen::prelude::*;

fn js_error(e: &ImportError) -> JsValue {
    let err = Error::new(&e.to_string());
    let _ = Reflect::set(
        &err,
        &JsValue::from_str("code"),
        &JsValue::from_str(e.code()),
    );
    err.into()
}

fn invalid_input(reason: impl Into<String>) -> JsValue {
    js_error(&ImportError::from(
        epiora_core::EngineError::XlsformInvalid {
            reason: reason.into(),
        },
    ))
}

fn options<T: DeserializeOwned>(value: JsValue) -> Result<T, JsValue> {
    serde_wasm_bindgen::from_value(value).map_err(|e| invalid_input(e.to_string()))
}

fn output<T: Serialize + ?Sized>(value: &T) -> Result<JsValue, JsValue> {
    value
        .serialize(&serde_wasm_bindgen::Serializer::json_compatible())
        .map_err(|e| invalid_input(e.to_string()))
}

/// `parseXlsform(bytes)` — XLSForm workbook bytes → `FormSpec` JSON.
#[wasm_bindgen(js_name = parseXlsform)]
pub fn parse_xlsform(bytes: &[u8]) -> Result<JsValue, JsValue> {
    output(&xlsform::parse(bytes).map_err(|e| js_error(&e))?)
}

/// `parseRedcapDictionary(bytes)` — REDCap data-dictionary CSV bytes →
/// `FormSpec` JSON.
#[wasm_bindgen(js_name = parseRedcapDictionary)]
pub fn parse_redcap_dictionary(bytes: &[u8]) -> Result<JsValue, JsValue> {
    output(&redcap_dict::parse(bytes).map_err(|e| js_error(&e))?)
}

/// One dataset in the JSON form of a mapped bridge import. `snapshot`
/// is the canonical `EPSN` byte encoding as a JSON byte array;
/// `schema` is metadata for choosing a target before decoding it.
#[derive(Serialize)]
struct WasmBridgeDataset {
    name: String,
    rows: usize,
    schema: Vec<(String, ValueType)>,
    content_hash: String,
    snapshot: Vec<u8>,
}

/// The JSON form of [`BridgeImport`]; `epiora-core`'s `Dataset` itself
/// deliberately has no serde representation, so snapshots are the
/// lossless transfer form.
#[derive(Serialize)]
struct WasmBridgeImport {
    datasets: Vec<WasmBridgeDataset>,
    links: Vec<epiora_bridge::Link>,
    key: epiora_bridge::RecordKeySpec,
    report: epiora_bridge::ImportReport,
}

fn wasm_import(import: &BridgeImport) -> WasmBridgeImport {
    WasmBridgeImport {
        datasets: import
            .datasets
            .iter()
            .map(|dataset| WasmBridgeDataset {
                name: dataset.id().to_string(),
                rows: dataset.row_count(),
                schema: dataset
                    .columns()
                    .iter()
                    .map(|column| (column.name.clone(), column.data.value_type()))
                    .collect(),
                content_hash: dataset.content_hash_hex(),
                snapshot: epiora_core::snapshot::encode_snapshot(dataset),
            })
            .collect(),
        links: import.links.clone(),
        key: import.key.clone(),
        report: import.report.clone(),
    }
}

/// `mapRecords(form, source)` — maps an already read export file. The
/// `source` JSON is the serde form of `RecordSource` (for example
/// `{kind:"kobo_xlsx",name,bytes}`).
#[wasm_bindgen(js_name = mapRecords)]
pub fn map_records(form_value: JsValue, source_value: JsValue) -> Result<JsValue, JsValue> {
    let form: FormSpec = options(form_value)?;
    let source: RecordSource = options(source_value)?;
    let import = records::map(&form, source).map_err(|e| js_error(&e))?;
    output(&wasm_import(&import))
}
