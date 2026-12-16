//! KoboToolbox API v2 pulling. The pull validates paginated submission
//! pages before downloading the XLSX export, so a partial response
//! never reaches the importer.

use super::tokens::TokenBackend;
use super::{
    bytes, endpoint, join_url, json, secret, string, validate_platform_url, BridgeError,
    BridgeHttp, BridgeRequest, BridgeSource, FormRef, PulledExport,
};
use serde_json::Value;

const PAGE_SIZE: u64 = 1000;

fn auth(secret: &str) -> Vec<(String, String)> {
    vec![("Authorization".to_string(), format!("Token {secret}"))]
}

fn asset_url(source: &BridgeSource, form: &FormRef) -> String {
    endpoint(
        &source.base_url,
        &format!("api/v2/assets/{}/", super::encode_component(&form.id)),
    )
}

async fn json_get(
    http: &impl BridgeHttp,
    base: &str,
    url: &str,
    headers: Vec<(String, String)>,
) -> Result<Value, BridgeError> {
    validate_platform_url(base, url)?;
    json(http, BridgeRequest::get(url.to_string(), headers)).await
}

async fn paged_results(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    first_url: String,
    headers: &[(String, String)],
) -> Result<(Vec<Value>, Option<u64>), BridgeError> {
    let mut url = Some(first_url);
    let mut rows = Vec::new();
    let mut count = None;
    let mut pages = 0u32;
    while let Some(current) = url {
        pages += 1;
        if pages > 1000 {
            return Err(BridgeError::network());
        }
        let page = json_get(http, &source.base_url, &current, headers.to_vec()).await?;
        if count.is_none() {
            count = page.get("count").and_then(Value::as_u64);
        }
        let Some(results) = page.get("results").and_then(Value::as_array) else {
            return Err(BridgeError::network());
        };
        rows.extend(results.iter().cloned());
        match page.get("next") {
            Some(Value::String(next)) => {
                let next = join_url(&current, next)?;
                validate_platform_url(&source.base_url, &next)?;
                url = Some(next);
            }
            Some(Value::Null) | None => url = None,
            _ => return Err(BridgeError::network()),
        }
    }
    Ok((rows, count))
}

/// Lists deployed survey assets visible to the token.
pub async fn list_forms<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
) -> Result<Vec<FormRef>, BridgeError> {
    let secret = secret(tokens, source).await?;
    let first = endpoint(&source.base_url, "api/v2/assets/?asset_type=survey");
    let (assets, _) = paged_results(http, source, first, &auth(&secret)).await?;
    let mut forms = Vec::new();
    for asset in assets {
        if asset.get("asset_type").and_then(Value::as_str) != Some("survey") {
            continue;
        }
        let id = string(&asset, "uid")?;
        let name = string(&asset, "name")?;
        forms.push(FormRef {
            id: id.to_string(),
            name: name.to_string(),
            project_id: None,
            version: super::optional_string(&asset, "deployed_version_id"),
        });
    }
    Ok(forms)
}

async fn pull_data_pages(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    form: &FormRef,
    headers: &[(String, String)],
) -> Result<u64, BridgeError> {
    let first = format!("{}data/?limit={PAGE_SIZE}", asset_url(source, form));
    let (rows, count) = paged_results(http, source, first, headers).await?;
    let row_count = rows.len() as u64;
    if let Some(expected) = count {
        if expected != row_count {
            return Err(BridgeError::network());
        }
    }
    Ok(row_count)
}

fn json_bool(object: &serde_json::Map<String, Value>, key: &str, default: bool) -> bool {
    object.get(key).and_then(Value::as_bool).unwrap_or(default)
}

/// The export shape Task 16's independent golden and the XLS mapper are
/// built on: XML question names, all form versions and both the original
/// select-multiple column and its boolean detail columns.
fn canonical_xlsx_setting(setting: &Value) -> bool {
    if setting
        .get("data_url_xlsx")
        .and_then(Value::as_str)
        .is_none()
    {
        return false;
    }
    let Some(object) = setting.get("export_settings").and_then(Value::as_object) else {
        return false;
    };
    let fields_empty = object
        .get("fields")
        .and_then(Value::as_array)
        .is_none_or(|fields| fields.is_empty());
    object.get("lang").and_then(Value::as_str) == Some("_xml")
        && object
            .get("type")
            .and_then(Value::as_str)
            .is_none_or(|ty| ty == "xls")
        && fields_empty
        && object.get("group_sep").and_then(Value::as_str) == Some("/")
        && object.get("multiple_select").and_then(Value::as_str) == Some("both")
        && json_bool(object, "fields_from_all_versions", false)
        && !json_bool(object, "xls_types_as_text", false)
        && !json_bool(object, "hierarchy_in_labels", false)
        && !json_bool(object, "include_media_url", false)
}

fn export_setting_url(
    source: &BridgeSource,
    form: &FormRef,
    settings: &[Value],
) -> Result<String, BridgeError> {
    // The bridge is read-only: it never creates a server-side export
    // setting. Use an existing synchronous XLSX setting only when its
    // shape is the one the mapper and golden are defined for; absent
    // that configuration the pull is a typed bridge_not_found rather
    // than a partial or wrong-shaped export.
    let chosen = settings
        .iter()
        .find(|setting| canonical_xlsx_setting(setting))
        .ok_or_else(BridgeError::not_found)?;
    if let Ok(url) = string(chosen, "url") {
        return join_url(&source.base_url, url);
    }
    let uid = string(chosen, "uid")?;
    Ok(format!(
        "{}export-settings/{}/",
        asset_url(source, form),
        super::encode_component(uid)
    ))
}

/// Pulls one Kobo asset as XLSForm + XLSX export bytes.
pub async fn pull<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
    form: &FormRef,
) -> Result<PulledExport, BridgeError> {
    let secret = secret(tokens, source).await?;
    let headers = auth(&secret);
    let asset_url = asset_url(source, form);
    let asset = json_get(http, &source.base_url, &asset_url, headers.clone()).await?;
    let form_name = string(&asset, "name").unwrap_or(&form.name).to_string();

    // Validate every paginated submission before touching the export:
    // a failure here must leave the app with no new version (spec §6.3).
    let row_count = pull_data_pages(http, source, form, &headers).await?;

    let settings_url = format!("{asset_url}export-settings/");
    let (settings, _) = paged_results(http, source, settings_url, &headers).await?;
    let detail_url = export_setting_url(source, form, &settings)?;
    validate_platform_url(&source.base_url, &detail_url)?;
    let detail = json_get(http, &source.base_url, &detail_url, headers.clone()).await?;
    if !canonical_xlsx_setting(&detail) {
        return Err(BridgeError::not_found());
    }
    let export_url = join_url(&source.base_url, string(&detail, "data_url_xlsx")?)?;
    validate_platform_url(&source.base_url, &export_url)?;
    let export_bytes = bytes(
        http,
        &source.base_url,
        BridgeRequest::get(export_url, headers.clone()),
    )
    .await?;

    let form_url = asset
        .get("downloads")
        .and_then(Value::as_array)
        .and_then(|downloads| {
            downloads
                .iter()
                .find(|download| download.get("format").and_then(Value::as_str) == Some("xls"))
        })
        .and_then(|download| download.get("url").and_then(Value::as_str))
        .or_else(|| asset.get("xls_link").and_then(Value::as_str))
        .ok_or_else(BridgeError::not_found)?;
    let form_url = join_url(&source.base_url, form_url)?;
    validate_platform_url(&source.base_url, &form_url)?;
    let form_bytes = bytes(
        http,
        &source.base_url,
        BridgeRequest::get(form_url, headers),
    )
    .await?;

    Ok(PulledExport {
        form_name,
        form_bytes,
        export_name: "data.xlsx".to_string(),
        export_bytes,
        row_count,
    })
}
