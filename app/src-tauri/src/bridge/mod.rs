//! Desktop collection-bridge API pulls (v1.2 Task 17a, spec §6.3).
//! The Rust side owns the network calls and credentials; it returns
//! only form metadata bytes plus the export bytes the app/worker maps
//! through `epiora-bridge-wasm`. Secrets are read from `tokens.rs`,
//! never returned, logged or included in errors.

pub mod tokens;

mod kobo;
mod odk;
mod redcap;
mod redirect;

use serde::{Deserialize, Serialize};

use tokens::TokenBackend;

/// The collection platform a source belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BridgePlatform {
    /// KoboToolbox.
    Kobo,
    /// ODK Central.
    Odk,
    /// REDCap.
    Redcap,
}

impl BridgePlatform {
    fn as_str(self) -> &'static str {
        match self {
            Self::Kobo => "kobo",
            Self::Odk => "odk",
            Self::Redcap => "redcap",
        }
    }
}

/// One server/account pair. Secrets never appear here; they cross IPC
/// once through `bridge_set_secret` and are read only from `TokenStore`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeSource {
    /// Collection platform.
    pub platform: BridgePlatform,
    /// Server base URL. A self-hosted path prefix is significant.
    pub base_url: String,
    /// Account name/email the secret belongs to.
    pub account: String,
    /// Persist in the OS keychain when true; process memory when false.
    pub remember: bool,
}

/// One importable form/project.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct FormRef {
    /// Platform-native form or project id.
    pub id: String,
    /// Display name.
    pub name: String,
    /// ODK project id; absent on Kobo/REDCap.
    pub project_id: Option<String>,
    /// Deployed/published version when the platform reports one.
    pub version: Option<String>,
}

/// The bytes a pull fetched. `form_bytes` are XLSForm bytes for
/// Kobo/ODK and the data-dictionary CSV for REDCap; `export_bytes` are
/// Kobo XLSX, ODK submissions ZIP or REDCap raw CSV.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PulledExport {
    /// Form/project display name.
    pub form_name: String,
    /// XLSForm or REDCap data-dictionary bytes.
    pub form_bytes: Vec<u8>,
    /// File-like export name used in provenance.
    pub export_name: String,
    /// Export bytes consumed by the bridge mapper.
    pub export_bytes: Vec<u8>,
    /// Root submission/record count observed while validating pagination.
    pub row_count: u64,
}

/// A bridge failure. Only `code` is machine-significant; `message` is
/// deliberately generic and carries no URL, response body or secret.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeError {
    code: String,
    message: String,
}

impl BridgeError {
    /// The stable machine-readable error code.
    pub fn code(&self) -> &str {
        &self.code
    }

    pub(crate) fn auth() -> Self {
        Self::new(
            "bridge_auth",
            "the bridge credentials are missing or rejected",
        )
    }

    pub(crate) fn not_found() -> Self {
        Self::new(
            "bridge_not_found",
            "the bridge form or project was not found",
        )
    }

    pub(crate) fn rate_limited() -> Self {
        Self::new(
            "bridge_rate_limited",
            "the bridge server rate-limited the pull",
        )
    }

    pub(crate) fn network() -> Self {
        Self::new("bridge_network", "the bridge server could not be pulled")
    }

    fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.to_string(),
            message: message.to_string(),
        }
    }
}

impl std::fmt::Display for BridgeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for BridgeError {}

/// One HTTP request made by a platform implementation. Bodies can hold
/// credentials (ODK login, REDCap token), so this type intentionally
/// has no `Debug` implementation.
pub struct BridgeRequest {
    /// HTTP method (`GET` or `POST`).
    pub method: String,
    /// Absolute request URL.
    pub url: String,
    /// Header name/value pairs.
    pub headers: Vec<(String, String)>,
    /// Request body.
    pub body: Vec<u8>,
}

impl BridgeRequest {
    pub(crate) fn get(url: String, headers: Vec<(String, String)>) -> Self {
        Self {
            method: "GET".to_string(),
            url,
            headers,
            body: Vec::new(),
        }
    }

    pub(crate) fn post(url: String, headers: Vec<(String, String)>, body: Vec<u8>) -> Self {
        Self {
            method: "POST".to_string(),
            url,
            headers,
            body,
        }
    }
}

/// One HTTP response.
pub struct BridgeResponse {
    /// HTTP status code.
    pub status: u16,
    /// Response header name/value pairs.
    pub headers: Vec<(String, String)>,
    /// Response body bytes.
    pub body: Vec<u8>,
}

/// The HTTP abstraction the replay tests implement.
pub trait BridgeHttp {
    /// Sends one request. Transport failure maps to `bridge_network`.
    fn send(
        &self,
        request: BridgeRequest,
    ) -> impl std::future::Future<Output = Result<BridgeResponse, BridgeError>> + Send;
}

/// Production HTTP client. rustls is mandatory and invalid TLS is a
/// `bridge_network` failure; it is never bypassed. Redirects stay
/// disabled in reqwest so downloads validate every hop themselves.
pub struct ReqwestHttp {
    client: reqwest::Client,
}

impl ReqwestHttp {
    /// Builds the production client.
    pub fn new() -> Result<Self, BridgeError> {
        let client = reqwest::Client::builder()
            .use_rustls_tls()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| BridgeError::network())?;
        Ok(Self { client })
    }
}

impl BridgeHttp for ReqwestHttp {
    async fn send(&self, request: BridgeRequest) -> Result<BridgeResponse, BridgeError> {
        let method = match request.method.as_str() {
            "GET" => reqwest::Method::GET,
            "POST" => reqwest::Method::POST,
            _ => return Err(BridgeError::network()),
        };
        let url = reqwest::Url::parse(&request.url).map_err(|_| BridgeError::network())?;
        let mut builder = self.client.request(method, url).body(request.body);
        for (name, value) in request.headers {
            let name = reqwest::header::HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| BridgeError::network())?;
            let value = reqwest::header::HeaderValue::from_str(&value)
                .map_err(|_| BridgeError::network())?;
            builder = builder.header(name, value);
        }
        let response = self
            .client
            .execute(builder.build().map_err(|_| BridgeError::network())?)
            .await
            .map_err(|_| BridgeError::network())?;
        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .filter_map(|(name, value)| {
                value
                    .to_str()
                    .ok()
                    .map(|value| (name.as_str().to_string(), value.to_string()))
            })
            .collect();
        let body = response
            .bytes()
            .await
            .map_err(|_| BridgeError::network())?
            .to_vec();
        Ok(BridgeResponse {
            status,
            headers,
            body,
        })
    }
}

pub(crate) fn endpoint(base: &str, path: &str) -> String {
    format!(
        "{}/{}",
        base.trim_end_matches('/'),
        path.trim_start_matches('/')
    )
}

pub(crate) fn encode_component(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

pub(crate) fn join_url(base: &str, link: &str) -> Result<String, BridgeError> {
    let base = reqwest::Url::parse(base).map_err(|_| BridgeError::network())?;
    Ok(base
        .join(link)
        .map_err(|_| BridgeError::network())?
        .to_string())
}

pub(crate) fn same_origin(base: &str, url: &str) -> Result<(), BridgeError> {
    let base = reqwest::Url::parse(base).map_err(|_| BridgeError::network())?;
    let url = reqwest::Url::parse(url).map_err(|_| BridgeError::network())?;
    if base.scheme() == url.scheme()
        && base.host_str() == url.host_str()
        && base.port_or_known_default() == url.port_or_known_default()
    {
        Ok(())
    } else {
        Err(BridgeError::network())
    }
}

pub(crate) fn validate_platform_url(base: &str, url: &str) -> Result<(), BridgeError> {
    same_origin(base, url)
}

pub(crate) async fn send(
    http: &impl BridgeHttp,
    request: BridgeRequest,
) -> Result<BridgeResponse, BridgeError> {
    redirect::status_result(http.send(request).await?)
}

pub(crate) async fn json(
    http: &impl BridgeHttp,
    request: BridgeRequest,
) -> Result<serde_json::Value, BridgeError> {
    let response = send(http, request).await?;
    serde_json::from_slice(&response.body).map_err(|_| BridgeError::network())
}

pub(crate) async fn bytes(
    http: &impl BridgeHttp,
    base_url: &str,
    request: BridgeRequest,
) -> Result<Vec<u8>, BridgeError> {
    if request.method == "GET" {
        redirect::get_bytes(http, base_url, request).await
    } else {
        Ok(send(http, request).await?.body)
    }
}

pub(crate) async fn secret<T: TokenBackend>(
    tokens: &T,
    source: &BridgeSource,
) -> Result<String, BridgeError> {
    tokens.get(source)?.ok_or_else(BridgeError::auth)
}

pub(crate) fn string<'a>(value: &'a serde_json::Value, key: &str) -> Result<&'a str, BridgeError> {
    value
        .get(key)
        .and_then(serde_json::Value::as_str)
        .ok_or_else(BridgeError::network)
}

pub(crate) fn optional_string(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(ToString::to_string)
}

/// Stores a first-use secret through the token backend. This free
/// function is the library half of the `bridge_set_secret` command.
pub fn set_secret<T: TokenBackend>(
    tokens: &T,
    source: &BridgeSource,
    secret: &str,
) -> Result<(), BridgeError> {
    tokens.set(source, secret)
}

/// Clears both keychain and memory copies of a source secret.
pub fn forget<T: TokenBackend>(tokens: &T, source: &BridgeSource) -> Result<(), BridgeError> {
    tokens.forget(source)
}

/// Lists importable forms/projects for the source.
pub async fn list_forms<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
) -> Result<Vec<FormRef>, BridgeError> {
    match source.platform {
        BridgePlatform::Kobo => kobo::list_forms(http, tokens, source).await,
        BridgePlatform::Odk => odk::list_forms(http, tokens, source).await,
        BridgePlatform::Redcap => redcap::list_forms(http, tokens, source).await,
    }
}

/// Pulls one form as form metadata + mapper-consumable export bytes.
pub async fn pull<T: TokenBackend>(
    http: &impl BridgeHttp,
    tokens: &T,
    source: &BridgeSource,
    form: &FormRef,
) -> Result<PulledExport, BridgeError> {
    match source.platform {
        BridgePlatform::Kobo => kobo::pull(http, tokens, source, form).await,
        BridgePlatform::Odk => odk::pull(http, tokens, source, form).await,
        BridgePlatform::Redcap => redcap::pull(http, tokens, source, form).await,
    }
}

pub(crate) fn platform_key(source: &BridgeSource) -> &'static str {
    source.platform.as_str()
}
