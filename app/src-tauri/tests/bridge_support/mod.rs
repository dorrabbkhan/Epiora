//! Shared replay harness for the Task 17 bridge integration tests.

pub mod nested_repeat_tests;
pub mod redirect_tests;
pub mod token_tests;

use std::path::PathBuf;
use std::sync::Mutex;

use epiora_app::bridge::{
    BridgeHttp, BridgePlatform, BridgeRequest, BridgeResponse, BridgeSource, FormRef,
};
use serde_json::Value as Json;

pub const KOBO_TOKEN: &str = "kobo-test-token-7fb21c98";
pub const ODK_PASSWORD: &str = "odk-test-password-51d0ad42";
pub const REDCAP_TOKEN: &str = "redcap-test-token-06c2ac91";

pub fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
}

pub fn fixture(path: &str) -> PathBuf {
    root().join("fixtures/bridge").join(path)
}

fn base64_decode(input: &str) -> Vec<u8> {
    let value = |c: u8| -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some(u32::from(c - b'A')),
            b'a'..=b'z' => Some(u32::from(c - b'a') + 26),
            b'0'..=b'9' => Some(u32::from(c - b'0') + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let mut out = Vec::new();
    let mut queue = 0u32;
    let mut bits = 0u32;
    for byte in input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
    {
        let Some(v) = value(byte) else {
            panic!("invalid base64 byte in recorded response")
        };
        queue = (queue << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((queue >> bits) & 0xff) as u8);
            queue &= (1u32 << bits) - 1;
        }
    }
    out
}

pub struct Recorded {
    pub method: String,
    pub url: String,
    pub status: u16,
    pub body: Vec<u8>,
    pub effective_url: Option<String>,
}

pub fn read_recorded(path: &str, base: &str) -> Recorded {
    let raw = std::fs::read_to_string(fixture(path)).unwrap();
    // `<redacted-host>` is a host token in the recording. Replacing the
    // whole origin lets the same recording exercise a self-hosted base
    // URL that itself has a port and a path prefix.
    let raw = raw.replace("https://<redacted-host>", base.trim_end_matches('/'));
    // The recorder used page size 2 so a small project exercises
    // pagination. Production pulls ask for 1000; rewriting both plain
    // and OData-percent-encoded spellings preserves the recording's
    // page sequence without changing the fixture bytes on disk.
    let raw = raw
        .replace("limit=2", "limit=1000")
        .replace("$top=2", "$top=1000")
        .replace("%24top%3D2", "%24top%3D1000")
        .replace("%24top=2", "%24top=1000");
    let json: Json = serde_json::from_str(&raw).unwrap();
    let body = &json["body"];
    let bytes = if body.get("encoding").and_then(Json::as_str) == Some("base64") {
        base64_decode(body["data"].as_str().unwrap())
    } else {
        serde_json::to_vec(body).unwrap()
    };
    Recorded {
        method: json["request"]["method"].as_str().unwrap().to_string(),
        url: json["request"]["url"].as_str().unwrap().to_string(),
        status: json["response"]["status"].as_u64().unwrap() as u16,
        body: bytes,
        effective_url: json["response"]
            .get("effective_url")
            .and_then(Json::as_str)
            .map(|url| {
                // Redirect targets are URLs, not opaque route keys: the
                // production client normalises redacted path placeholders
                // before sending the follow-up request.
                reqwest::Url::parse(url)
                    .map(|parsed| parsed.to_string())
                    .unwrap_or_else(|_| url.to_string())
            }),
    }
}

pub struct Route {
    pub method: String,
    pub url: String,
    pub body_contains: Option<String>,
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

type RequestLog = (String, String, Vec<(String, String)>);

pub struct ReplayHttp {
    pub routes: Vec<Route>,
    requests: Mutex<Vec<RequestLog>>,
}

impl ReplayHttp {
    pub fn new() -> Self {
        Self {
            routes: Vec::new(),
            requests: Mutex::new(Vec::new()),
        }
    }

    pub fn add_recorded(&mut self, path: &str, base: &str) {
        let r = read_recorded(path, base);
        let redirect_target = r
            .effective_url
            .as_ref()
            .filter(|target| r.method == "GET" && *target != &r.url);
        if let Some(target) = redirect_target {
            self.routes.push(Route {
                method: r.method.clone(),
                url: r.url,
                body_contains: None,
                status: 302,
                headers: vec![("location".to_string(), target.clone())],
                body: Vec::new(),
            });
            self.routes.push(Route {
                method: r.method,
                url: target.clone(),
                body_contains: None,
                status: r.status,
                headers: Vec::new(),
                body: r.body,
            });
        } else {
            self.routes.push(Route {
                method: r.method,
                url: r.url,
                body_contains: None,
                status: r.status,
                headers: Vec::new(),
                body: r.body,
            });
        }
    }

    pub fn add_post_body(&mut self, url: &str, body_contains: &str, status: u16, body: Vec<u8>) {
        self.routes.push(Route {
            method: "POST".to_string(),
            url: url.to_string(),
            body_contains: Some(body_contains.to_string()),
            status,
            headers: Vec::new(),
            body,
        });
    }

    pub fn fail_url_containing(&mut self, needle: &str) {
        for route in &mut self.routes {
            if route.url.contains(needle) {
                route.status = 500;
                route.body = b"server error".to_vec();
            }
        }
    }

    pub fn requests(&self) -> Vec<(String, String)> {
        self.requests
            .lock()
            .unwrap()
            .iter()
            .map(|(method, url, _)| (method.clone(), url.clone()))
            .collect()
    }

    pub fn authorization_values_for_url(&self, url: &str) -> Vec<Option<String>> {
        self.requests
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, request_url, _)| request_url == url)
            .map(|(_, _, headers)| {
                headers
                    .iter()
                    .find(|(name, _)| name.eq_ignore_ascii_case("authorization"))
                    .map(|(_, value)| value.clone())
            })
            .collect()
    }

    pub fn count_urls_containing(&self, needle: &str) -> usize {
        self.requests()
            .iter()
            .filter(|(_, url)| url.contains(needle))
            .count()
    }

    pub fn count_exact_url(&self, method: &str, url: &str) -> usize {
        self.requests()
            .iter()
            .filter(|(m, u)| m == method && u == url)
            .count()
    }
}

impl BridgeHttp for ReplayHttp {
    fn send(
        &self,
        request: BridgeRequest,
    ) -> impl std::future::Future<Output = Result<BridgeResponse, epiora_app::bridge::BridgeError>> + Send
    {
        self.requests.lock().unwrap().push((
            request.method.clone(),
            request.url.clone(),
            request.headers.clone(),
        ));
        let body = String::from_utf8_lossy(&request.body).into_owned();
        let found = self.routes.iter().rev().find(|route| {
            route.method == request.method
                && route.url == request.url
                && route
                    .body_contains
                    .as_ref()
                    .is_none_or(|needle| body.contains(needle))
        });
        let result = match found {
            Some(route) => Ok(BridgeResponse {
                status: route.status,
                headers: route.headers.clone(),
                body: route.body.clone(),
            }),
            None => panic!("no recorded route for {} {}", request.method, request.url),
        };
        async move { result }
    }
}

pub fn source(platform: BridgePlatform, base_url: &str, account: &str) -> BridgeSource {
    BridgeSource {
        platform,
        base_url: base_url.to_string(),
        account: account.to_string(),
        remember: true,
    }
}

pub fn kobo_source(base: &str) -> BridgeSource {
    source(BridgePlatform::Kobo, base, "analyst")
}

pub fn odk_source(base: &str) -> BridgeSource {
    source(BridgePlatform::Odk, base, "analyst@example.test")
}

pub fn redcap_source(base: &str) -> BridgeSource {
    source(BridgePlatform::Redcap, base, "project-analyst")
}

pub fn kobo_form() -> FormRef {
    FormRef {
        id: "aRcw5zcGzFJPrEV9U7AhcJ".to_string(),
        name: "Epiora bridge test (Kobo)".to_string(),
        project_id: None,
        version: None,
    }
}

pub fn odk_form() -> FormRef {
    FormRef {
        id: "epiora_bridge_odk".to_string(),
        name: "Epiora bridge test (ODK)".to_string(),
        project_id: Some("1".to_string()),
        version: None,
    }
}

pub fn redcap_form() -> FormRef {
    FormRef {
        id: "1".to_string(),
        name: "validation-types-1".to_string(),
        project_id: None,
        version: None,
    }
}

pub fn kobo_replay(base: &str) -> ReplayHttp {
    let mut http = ReplayHttp::new();
    for file in [
        "kobo/epiora_bridge_kobo/recorded/asset.json",
        "kobo/epiora_bridge_kobo/recorded/form-xlsx.json",
        "kobo/epiora_bridge_kobo/recorded/data-page-001.json",
        "kobo/epiora_bridge_kobo/recorded/data-page-002.json",
        "kobo/epiora_bridge_kobo/recorded/data-page-003.json",
        "kobo/epiora_bridge_kobo/recorded/data-page-004.json",
        "kobo/epiora_bridge_kobo/recorded/data-page-005.json",
        "kobo/epiora_bridge_kobo/recorded/export-settings-list.json",
        "kobo/epiora_bridge_kobo/recorded/export-settings.json",
        "kobo/epiora_bridge_kobo/recorded/export-xlsx.json",
    ] {
        http.add_recorded(file, base);
    }
    http
}

pub fn odk_replay(base: &str) -> ReplayHttp {
    let mut http = ReplayHttp::new();
    for file in [
        "odk/epiora_bridge_odk/recorded/session.json",
        "odk/epiora_bridge_odk/recorded/form.json",
        "odk/epiora_bridge_odk/recorded/form-xlsx.json",
        "odk/epiora_bridge_odk/recorded/odata-submissions-page-001.json",
        "odk/epiora_bridge_odk/recorded/odata-submissions-page-002.json",
        "odk/epiora_bridge_odk/recorded/odata-submissions-page-003.json",
        "odk/epiora_bridge_odk/recorded/odata-members-001-page-001.json",
        "odk/epiora_bridge_odk/recorded/odata-members-002-page-001.json",
        "odk/epiora_bridge_odk/recorded/odata-members-003-page-001.json",
        "odk/epiora_bridge_odk/recorded/odata-members-004-page-001.json",
        "odk/epiora_bridge_odk/recorded/odata-members-005-page-001.json",
        "odk/epiora_bridge_odk/recorded/submissions-csv-zip.json",
    ] {
        http.add_recorded(file, base);
    }
    http
}

pub fn redcap_replay(base: &str, project: &str) -> ReplayHttp {
    let http_base = format!("{}/api/", base.trim_end_matches('/'));
    let mut http = ReplayHttp::new();
    let project_json = serde_json::to_vec(&serde_json::json!({
        "project_id": 1,
        "project_title": project,
    }))
    .unwrap();
    http.add_post_body(&http_base, "content=project", 200, project_json);
    http.add_post_body(
        &http_base,
        "content=metadata",
        200,
        std::fs::read(fixture(&format!("redcap/{project}/dictionary.csv"))).unwrap(),
    );
    http.add_post_body(
        &http_base,
        "content=record",
        200,
        std::fs::read(fixture(&format!("redcap/{project}/data.csv"))).unwrap(),
    );
    http
}
