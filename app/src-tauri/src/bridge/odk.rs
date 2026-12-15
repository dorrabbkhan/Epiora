//! ODK Central REST/OData pulling. The OData crawl validates every
//! submission and repeat-group page before the submissions ZIP is
//! downloaded, so a failed page cannot become a partial import.

use super::tokens::TokenBackend;
use super::{
    bytes, endpoint, join_url, json, secret, string, validate_platform_url, BridgeError,
    BridgeHttp, BridgeRequest, BridgeSource, FormRef, PulledExport,
};
use serde_json::Value;
use std::collections::BTreeSet;

const PAGE_SIZE: u64 = 1000;
/// Deepest navigation-link level crawled below the root Submissions table.
const MAX_ODATA_DEPTH: u32 = 16;
/// Maximum total OData pages fetched across the root and every repeat level.
const MAX_ODATA_PAGES: u32 = 10_000;

fn bearer(token: &str) -> Vec<(String, String)> {
    vec![("Authorization".to_string(), format!("Bearer {token}"))]
}

async fn login(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    password: &str,
) -> Result<String, BridgeError> {
    let body = serde_json::to_vec(&serde_json::json!({
        "email": source.account,
        "password": password,
    }))
    .map_err(|_| BridgeError::network())?;
    let response = json(
        http,
        BridgeRequest::post(
            endpoint(&source.base_url, "v1/sessions"),
            vec![("Content-Type".to_string(), "application/json".to_string())],
            body,
        ),
    )
    .await?;
    Ok(string(&response, "token")?.to_string())
}

fn form_base(source: &BridgeSource, form: &FormRef) -> Result<String, BridgeError> {
    let project = form
        .project_id
        .as_deref()
        .ok_or_else(BridgeError::not_found)?;
    Ok(endpoint(
        &source.base_url,
        &format!(
            "v1/projects/{}/forms/{}",
            super::encode_component(project),
            super::encode_component(&form.id)
        ),
    ))
}

async fn json_get(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    url: &str,
    token: &str,
) -> Result<Value, BridgeError> {
    validate_platform_url(&source.base_url, url)?;
    json(http, BridgeRequest::get(url.to_string(), bearer(token))).await
}

/// Lists forms in every project visible to the web user.
pub async fn list_forms<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
) -> Result<Vec<FormRef>, BridgeError> {
    let password = secret(tokens, source).await?;
    let token = login(http, source, &password).await?;
    let projects_url = endpoint(&source.base_url, "v1/projects");
    let projects = json_get(http, source, &projects_url, &token).await?;
    let Some(projects) = projects.as_array() else {
        return Err(BridgeError::network());
    };
    let mut forms = Vec::new();
    for project in projects {
        let id = match project.get("id").and_then(Value::as_u64) {
            Some(id) => id.to_string(),
            None => continue,
        };
        let forms_url = endpoint(
            &source.base_url,
            &format!("v1/projects/{}/forms", super::encode_component(&id)),
        );
        let listed = json_get(http, source, &forms_url, &token).await?;
        let Some(items) = listed.as_array() else {
            return Err(BridgeError::network());
        };
        for item in items {
            let id = string(item, "xmlFormId")?;
            let name = string(item, "name").unwrap_or(id);
            forms.push(FormRef {
                id: id.to_string(),
                name: name.to_string(),
                project_id: Some(project_id(id, project)),
                version: super::optional_string(item, "version"),
            });
        }
    }
    Ok(forms)
}

fn project_id(_form_id: &str, project: &Value) -> String {
    project
        .get("id")
        .and_then(Value::as_u64)
        .map(|id| id.to_string())
        .unwrap_or_default()
}

fn collect_navigation_links(value: &Value, links: &mut Vec<String>) {
    match value {
        Value::Object(object) => {
            for (key, child) in object {
                if key.ends_with("@odata.navigationLink") {
                    if let Some(link) = child.as_str() {
                        links.push(link.to_string());
                    }
                }
                collect_navigation_links(child, links);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_navigation_links(item, links);
            }
        }
        _ => {}
    }
}

fn navigation_links(row: &Value) -> Vec<String> {
    let mut links = Vec::new();
    collect_navigation_links(row, &mut links);
    links
}

async fn crawl_odata(
    http: &impl BridgeHttp,
    source: &BridgeSource,
    service: &str,
    token: &str,
) -> Result<u64, BridgeError> {
    let service_root = format!("{}/", service.trim_end_matches('/'));
    let root = format!("{service}/Submissions?$top={PAGE_SIZE}");
    let mut pending = vec![(root.clone(), 0u32)];
    let mut queued_links = BTreeSet::from([root]);
    let mut visited_pages = BTreeSet::new();
    let mut total_pages = 0u32;
    let mut row_count = 0u64;

    while let Some((first, depth)) = pending.pop() {
        if depth > MAX_ODATA_DEPTH {
            return Err(BridgeError::network());
        }
        let mut link = Some(first);
        while let Some(current) = link {
            // Exact normalised URLs are the cycle guard: a server that
            // points pagination or navigation back at a visited page is
            // malformed rather than a reason to loop forever.
            if !visited_pages.insert(current.clone()) {
                return Err(BridgeError::network());
            }
            total_pages += 1;
            if total_pages > MAX_ODATA_PAGES {
                return Err(BridgeError::network());
            }
            validate_platform_url(&source.base_url, &current)?;
            let page = json_get(http, source, &current, token).await?;
            let Some(rows) = page.get("value").and_then(Value::as_array) else {
                return Err(BridgeError::network());
            };
            if depth == 0 {
                row_count += rows.len() as u64;
            }
            for row in rows {
                for navigation in navigation_links(row) {
                    if depth >= MAX_ODATA_DEPTH {
                        return Err(BridgeError::network());
                    }
                    // ODK navigation links are relative to the service
                    // document root, not to the paginated entity URL that
                    // carried the row.
                    let target = join_url(&service_root, &navigation)?;
                    validate_platform_url(&source.base_url, &target)?;
                    if queued_links.insert(target.clone()) {
                        pending.push((target, depth + 1));
                    }
                }
            }
            match page.get("@odata.nextLink") {
                Some(Value::String(next)) => {
                    let next = join_url(&current, next)?;
                    validate_platform_url(&source.base_url, &next)?;
                    link = Some(next);
                }
                Some(Value::Null) | None => link = None,
                _ => return Err(BridgeError::network()),
            }
        }
    }
    Ok(row_count)
}

/// Pulls one ODK form as XLSForm + submissions ZIP bytes.
pub async fn pull<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
    form: &FormRef,
) -> Result<PulledExport, BridgeError> {
    let password = secret(tokens, source).await?;
    let token = login(http, source, &password).await?;
    let base = form_base(source, form)?;
    let detail = json_get(http, source, &base, &token).await?;
    let form_name = string(&detail, "name").unwrap_or(&form.name).to_string();
    let form_url = format!("{base}.xlsx");
    let form_bytes = bytes(
        http,
        &source.base_url,
        BridgeRequest::get(form_url, bearer(&token)),
    )
    .await?;

    let row_count = crawl_odata(http, source, &format!("{base}.svc"), &token).await?;
    let zip_url = format!("{base}/submissions.csv.zip?attachments=false");
    validate_platform_url(&source.base_url, &zip_url)?;
    let export_bytes = bytes(
        http,
        &source.base_url,
        BridgeRequest::get(zip_url, bearer(&token)),
    )
    .await?;

    Ok(PulledExport {
        form_name,
        form_bytes,
        export_name: "submissions.csv.zip".to_string(),
        export_bytes,
        row_count,
    })
}
