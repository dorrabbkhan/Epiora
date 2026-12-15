//! Bounded redirect handling for credentialed GET downloads.
//! Redirects are followed one hop at a time so every target is
//! validated and credentials never cross to another origin.

use super::{BridgeError, BridgeHttp, BridgeRequest, BridgeResponse};

/// Maximum number of redirect hops a download may follow.
pub(crate) const MAX_REDIRECT_HOPS: u32 = 5;

pub(crate) fn status_result(response: BridgeResponse) -> Result<BridgeResponse, BridgeError> {
    match response.status {
        200..=299 => Ok(response),
        401 | 403 => Err(BridgeError::auth()),
        404 => Err(BridgeError::not_found()),
        429 => Err(BridgeError::rate_limited()),
        _ => Err(BridgeError::network()),
    }
}

fn absolute_url(url: &str) -> Result<reqwest::Url, BridgeError> {
    let parsed = reqwest::Url::parse(url).map_err(|_| BridgeError::network())?;
    if matches!(parsed.scheme(), "http" | "https") {
        Ok(parsed)
    } else {
        Err(BridgeError::network())
    }
}

fn origin(url: &reqwest::Url) -> (String, String, Option<u16>) {
    (
        url.scheme().to_string(),
        url.host_str().unwrap_or_default().to_string(),
        url.port_or_known_default(),
    )
}

fn redirect_location(headers: &[(String, String)]) -> Result<&str, BridgeError> {
    let mut locations = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("location"))
        .map(|(_, value)| value.as_str());
    let Some(location) = locations.next() else {
        return Err(BridgeError::network());
    };
    if locations.next().is_some() {
        return Err(BridgeError::network());
    }
    Ok(location)
}

fn redirect_target(current: &reqwest::Url, location: &str) -> Result<reqwest::Url, BridgeError> {
    let target = current.join(location).map_err(|_| BridgeError::network())?;
    if !matches!(target.scheme(), "http" | "https") {
        return Err(BridgeError::network());
    }
    if current.scheme() == "https" && target.scheme() == "http" {
        return Err(BridgeError::network());
    }
    Ok(target)
}

fn drop_authorization(headers: &mut Vec<(String, String)>) {
    headers.retain(|(name, _)| {
        !name.eq_ignore_ascii_case("authorization")
            && !name.eq_ignore_ascii_case("proxy-authorization")
    });
}

fn is_redirect(status: u16) -> bool {
    matches!(status, 301 | 302 | 303 | 307 | 308)
}

/// Downloads a GET body, following at most `MAX_REDIRECT_HOPS` redirects.
/// Authorization headers are retained only while every target stays on
/// the configured source origin; once a redirect leaves that origin they
/// are stripped for the rest of the chain.
pub(crate) async fn get_bytes(
    http: &impl BridgeHttp,
    base_url: &str,
    request: BridgeRequest,
) -> Result<Vec<u8>, BridgeError> {
    if request.method != "GET" {
        return Err(BridgeError::network());
    }
    let credential_origin = origin(&absolute_url(base_url)?);
    let mut url = request.url;
    let mut headers = request.headers;
    let mut send_credentials = true;
    let mut hops = 0u32;
    loop {
        let current = absolute_url(&url)?;
        let response = http
            .send(BridgeRequest::get(url.clone(), headers.clone()))
            .await?;
        if !is_redirect(response.status) {
            return Ok(status_result(response)?.body);
        }
        if hops >= MAX_REDIRECT_HOPS {
            return Err(BridgeError::network());
        }
        hops += 1;
        let target = redirect_target(&current, redirect_location(&response.headers)?)?;
        if send_credentials && origin(&target) != credential_origin {
            drop_authorization(&mut headers);
            send_credentials = false;
        }
        url = target.to_string();
    }
}
