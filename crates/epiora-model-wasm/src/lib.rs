//! `epiora-model-wasm` — the lazily loaded REGRESS/LOGISTIC binding
//! (v1.2 spec §5.5). This crate is deliberately thin: JSON/string
//! conversion, strict snapshot decoding, then the shared
//! `epiora_core::procedures::{regress,logistic}` implementations and
//! their receipt construction. No regression statistic is computed
//! here.
//!
//! Canonical snapshot bytes intentionally do not carry dataset
//! id/version. Because the procedure receipt must stamp the source
//! dataset exactly as the `means` path does, `ctx_json` accepts one
//! binding-level sidecar key, `dataset: {id, version}`. It is removed
//! before the rest of the object is deserialized as `RunContext`. A
//! missing sidecar is `InvalidOptions`: without it the export cannot
//! build the receipt `means` would build. The app worker and parity
//! harness pass it explicitly; future consumers must do the same.

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use epiora_core::model::ModelSpec;
use epiora_core::procedures::{logistic as logistic_proc, regress as regress_proc, RunContext};
use epiora_core::receipt::WorkingViewStamp;
use epiora_core::snapshot::decode_snapshot;
use epiora_core::EngineError;
use js_sys::{Error, Reflect};
use serde_json::Value;
use wasm_bindgen::prelude::*;

fn invalid(reason: impl Into<String>) -> EngineError {
    EngineError::InvalidOptions {
        reason: reason.into(),
    }
}

fn js_error(e: &EngineError) -> JsValue {
    let err = Error::new(&e.to_string());
    let _ = Reflect::set(
        &err,
        &JsValue::from_str("code"),
        &JsValue::from_str(e.code()),
    );
    err.into()
}

fn parse_spec(spec_json: &str) -> Result<ModelSpec, EngineError> {
    serde_json::from_str(spec_json)
        .map_err(|e| invalid(format!("spec_json is not a ModelSpec: {e}")))
}

fn identity(sidecar: Option<Value>) -> Result<(String, u64), EngineError> {
    let Some(dataset) = sidecar else {
        return Err(invalid(
            "ctx_json dataset.id and dataset.version are required",
        ));
    };
    let id = dataset
        .get("id")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("ctx_json dataset.id must be a string"))?
        .to_string();
    let version = dataset
        .get("version")
        .and_then(Value::as_u64)
        .ok_or_else(|| invalid("ctx_json dataset.version must be a non-negative integer"))?;
    Ok((id, version))
}

fn parse_ctx(ctx_json: &str) -> Result<(RunContext, String, u64), EngineError> {
    let mut value: Value = serde_json::from_str(ctx_json)
        .map_err(|e| invalid(format!("ctx_json is not JSON: {e}")))?;
    if !value.is_object() {
        return Err(invalid("ctx_json must be an object"));
    }
    let sidecar = value.get("dataset").cloned();
    let (id, version) = identity(sidecar)?;
    if let Some(obj) = value.as_object_mut() {
        obj.remove("dataset");
    }
    let ctx: RunContext = serde_json::from_value(value)
        .map_err(|e| invalid(format!("ctx_json is not a RunContext: {e}")))?;
    Ok((ctx, id, version))
}

fn serialize<T: serde::Serialize>(output: &T, what: &str) -> Result<String, EngineError> {
    serde_json::to_string(output)
        .map_err(|e| invalid(format!("{what} output does not serialize: {e}")))
}

fn check_version(version: f64) -> Result<u64, EngineError> {
    if version.is_finite() && version.fract() == 0.0 && version >= 0.0 && version <= u64::MAX as f64
    {
        Ok(version as u64)
    } else {
        Err(invalid("version must be a non-negative integer"))
    }
}

fn parse_options(spec_json: &str) -> Result<Value, EngineError> {
    serde_json::from_str(spec_json).map_err(|e| invalid(format!("spec_json is not JSON: {e}")))
}

fn parse_stamp(stamp_json: &str) -> Result<Option<WorkingViewStamp>, EngineError> {
    serde_json::from_str(stamp_json).map_err(|e| {
        invalid(format!(
            "stamp_json is not a working-view stamp or null: {e}"
        ))
    })
}

fn run_explain(
    snapshot: &[u8],
    id: &str,
    version: f64,
    procedure: &str,
    spec_json: &str,
    statistic: &str,
) -> Result<String, EngineError> {
    let version = check_version(version)?;
    let options = parse_options(spec_json)?;
    let ds = decode_snapshot(id, version, snapshot)?;
    let out = epiora_core::explain::explain_procedure(&ds, procedure, &options, statistic)?;
    serialize(&out, "explain")
}

fn run_export(
    snapshot: &[u8],
    id: &str,
    version: f64,
    stamp_json: &str,
    procedure: &str,
    spec_json: &str,
    receipt_sha: &str,
) -> Result<epiora_core::export::RExport, EngineError> {
    let version = check_version(version)?;
    let stamp = parse_stamp(stamp_json)?;
    let options = parse_options(spec_json)?;
    let view = decode_snapshot(id, version, snapshot)?;
    epiora_core::export::export_r(&view, stamp.as_ref(), procedure, &options, receipt_sha)
}

fn r_export_object(export: &epiora_core::export::RExport) -> Result<JsValue, JsValue> {
    let obj = js_sys::Object::new();
    let field_error = |e: JsValue| {
        js_error(&invalid(format!(
            "export object field could not be written: {e:?}"
        )))
    };
    Reflect::set(
        &obj,
        &JsValue::from_str("script"),
        &JsValue::from_str(&export.script),
    )
    .map_err(field_error)?;
    let csv = match &export.data_csv {
        Some(bytes) => js_sys::Uint8Array::from(bytes.as_slice()).into(),
        None => JsValue::NULL,
    };
    Reflect::set(&obj, &JsValue::from_str("dataCsv"), &csv).map_err(field_error)?;
    Ok(obj.into())
}

fn run_regress(snapshot: &[u8], spec_json: &str, ctx_json: &str) -> Result<String, EngineError> {
    let spec = parse_spec(spec_json)?;
    let (ctx, id, version) = parse_ctx(ctx_json)?;
    let ds = decode_snapshot(&id, version, snapshot)?;
    let output = regress_proc::run(&ds, &spec, &ctx)?;
    serialize(&output, "regress")
}

fn run_logistic(snapshot: &[u8], spec_json: &str, ctx_json: &str) -> Result<String, EngineError> {
    let spec = parse_spec(spec_json)?;
    let (ctx, id, version) = parse_ctx(ctx_json)?;
    let ds = decode_snapshot(&id, version, snapshot)?;
    let output = logistic_proc::run(&ds, &spec, &ctx)?;
    serialize(&output, "logistic")
}

/// `regress(snapshot, spec_json, ctx_json) -> JSON string` — the
/// lazily loaded linear-regression export. Success is the serialized
/// `ProcOutput<LinearResult>` (`result`, receipt, notes); errors are
/// JS `Error` objects with stable `.code`.
#[wasm_bindgen]
pub fn regress(snapshot: &[u8], spec_json: &str, ctx_json: &str) -> Result<String, JsValue> {
    run_regress(snapshot, spec_json, ctx_json).map_err(|e| js_error(&e))
}

/// `logistic(snapshot, spec_json, ctx_json) -> JSON string` — the
/// lazily loaded unconditional-logistic export, with the same result,
/// receipt and error conventions as [`regress`].
#[wasm_bindgen]
pub fn logistic(snapshot: &[u8], spec_json: &str, ctx_json: &str) -> Result<String, JsValue> {
    run_logistic(snapshot, spec_json, ctx_json).map_err(|e| js_error(&e))
}

/// `explain(snapshot, id, version, procedure, spec_json, statistic) ->
/// JSON string` — the regression explain trace computed on the exact
/// snapshot bytes the stored run used. Keeping this export in the lazy
/// model module leaves the size-gated core browser binding unchanged.
#[wasm_bindgen]
pub fn explain(
    snapshot: &[u8],
    id: &str,
    version: f64,
    procedure: &str,
    spec_json: &str,
    statistic: &str,
) -> Result<String, JsValue> {
    run_explain(snapshot, id, version, procedure, spec_json, statistic).map_err(|e| js_error(&e))
}

/// `exportR(snapshot, id, version, stamp_json, procedure, spec_json,
/// receipt_sha)` — the `lm`/`glm` script plus `data.csv` bytes of one
/// stored regression run. `stamp_json` is the receipt's working-view
/// stamp serialized as JSON, or `null`.
#[wasm_bindgen(js_name = exportR)]
pub fn export_r(
    snapshot: &[u8],
    id: &str,
    version: f64,
    stamp_json: &str,
    procedure: &str,
    spec_json: &str,
    receipt_sha: &str,
) -> Result<JsValue, JsValue> {
    let export = run_export(
        snapshot,
        id,
        version,
        stamp_json,
        procedure,
        spec_json,
        receipt_sha,
    )
    .map_err(|e| js_error(&e))?;
    r_export_object(&export)
}

/// Native access to the exact exported conversion path, used by the
/// bit-parity test so native and wasm execute the same wrapper rather
/// than parallel implementations.
#[cfg(not(target_arch = "wasm32"))]
pub fn native_regress(
    snapshot: &[u8],
    spec_json: &str,
    ctx_json: &str,
) -> Result<String, EngineError> {
    run_regress(snapshot, spec_json, ctx_json)
}

/// Native access to the exact exported logistic conversion path.
#[cfg(not(target_arch = "wasm32"))]
pub fn native_logistic(
    snapshot: &[u8],
    spec_json: &str,
    ctx_json: &str,
) -> Result<String, EngineError> {
    run_logistic(snapshot, spec_json, ctx_json)
}
