//! REDCap project-API pulling. REDCap uses one POST endpoint with the
//! token in the form body; errors and serialized results never echo it.

use super::tokens::TokenBackend;
use super::{
    bytes, endpoint, secret, BridgeError, BridgeHttp, BridgeRequest, BridgeSource, FormRef,
    PulledExport,
};
use serde_json::Value;

fn encode_form(fields: &[(&str, &str)]) -> Vec<u8> {
    fields
        .iter()
        .map(|(name, value)| {
            format!(
                "{}={}",
                super::encode_component(name),
                super::encode_component(value)
            )
        })
        .collect::<Vec<_>>()
        .join("&")
        .into_bytes()
}

async fn post(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    token: &str,
    fields: &[(&str, &str)],
) -> Result<Vec<u8>, BridgeError> {
    let mut owned = vec![("token", token)];
    owned.extend_from_slice(fields);
    bytes(
        http,
        &source.base_url,
        BridgeRequest::post(
            endpoint(&source.base_url, "api/"),
            vec![(
                "Content-Type".to_string(),
                "application/x-www-form-urlencoded".to_string(),
            )],
            encode_form(&owned),
        ),
    )
    .await
}

fn project_title(body: &[u8], fallback: &str) -> (String, String) {
    let Ok(value) = serde_json::from_slice::<Value>(body) else {
        return ("1".to_string(), fallback.to_string());
    };
    let object = if value.is_array() {
        value.get(0).unwrap_or(&value)
    } else {
        &value
    };
    let id = object
        .get("project_id")
        .and_then(|v| {
            v.as_u64()
                .map(|n| n.to_string())
                .or_else(|| v.as_str().map(ToString::to_string))
        })
        .unwrap_or_else(|| "1".to_string());
    let title = object
        .get("project_title")
        .and_then(Value::as_str)
        .unwrap_or(fallback)
        .to_string();
    (id, title)
}

/// REDCap tokens identify one project, so the list has one entry.
pub async fn list_forms<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
) -> Result<Vec<FormRef>, BridgeError> {
    let token = secret(tokens, source).await?;
    let project = post(
        http,
        source,
        &token,
        &[("content", "project"), ("format", "json")],
    )
    .await?;
    let (id, title) = project_title(&project, "REDCap project");
    Ok(vec![FormRef {
        id,
        name: title,
        project_id: None,
        version: None,
    }])
}

fn csv_data_rows(bytes: &[u8]) -> u64 {
    let mut rows = 0u64;
    let mut in_quotes = false;
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'"' if in_quotes && i + 1 < bytes.len() && bytes[i + 1] == b'"' => i += 1,
            b'"' => in_quotes = !in_quotes,
            b'\n' if !in_quotes => rows += 1,
            _ => {}
        }
        i += 1;
    }
    if rows > 0 {
        rows - 1
    } else {
        0
    }
}

/// Pulls the project's data dictionary and raw CSV export.
pub async fn pull<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
    form: &FormRef,
) -> Result<PulledExport, BridgeError> {
    let token = secret(tokens, source).await?;
    let project = post(
        http,
        source,
        &token,
        &[("content", "project"), ("format", "json")],
    )
    .await?;
    let (_, title) = project_title(&project, &form.name);
    let form_bytes = post(
        http,
        source,
        &token,
        &[("content", "metadata"), ("format", "csv")],
    )
    .await?;
    let export_bytes = post(
        http,
        source,
        &token,
        &[
            ("content", "record"),
            ("action", "export"),
            ("format", "csv"),
            ("type", "flat"),
        ],
    )
    .await?;
    Ok(PulledExport {
        form_name: title,
        form_bytes,
        export_name: "data.csv".to_string(),
        row_count: csv_data_rows(&export_bytes),
        export_bytes,
    })
}
