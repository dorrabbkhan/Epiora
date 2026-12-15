//! Focused redirect regression tests for credentialed bridge downloads.

use super::{
    kobo_form, kobo_replay, kobo_source, read_recorded, Recorded, ReplayHttp, Route, KOBO_TOKEN,
};
use epiora_app::bridge::tokens::MemoryTokenStore;
use epiora_app::bridge::{pull, BridgeError, PulledExport};

const EXPORT_XLSX_RECORDING: &str = "kobo/epiora_bridge_kobo/recorded/export-xlsx.json";

fn export_recording(base: &str) -> Recorded {
    read_recorded(EXPORT_XLSX_RECORDING, base)
}

fn redirect_route(url: &str, target: &str) -> Route {
    Route {
        method: "GET".to_string(),
        url: url.to_string(),
        body_contains: None,
        status: 302,
        headers: vec![("location".to_string(), target.to_string())],
        body: Vec::new(),
    }
}

fn ok_route(url: &str, body: &[u8]) -> Route {
    Route {
        method: "GET".to_string(),
        url: url.to_string(),
        body_contains: None,
        status: 200,
        headers: Vec::new(),
        body: body.to_vec(),
    }
}

async fn pull_kobo_with(http: &ReplayHttp, base: &str) -> Result<PulledExport, BridgeError> {
    let tokens = MemoryTokenStore::new();
    let source = kobo_source(base);
    tokens.set(&source, KOBO_TOKEN).unwrap();
    pull(http, &tokens, &source, &kobo_form()).await
}

#[tokio::test(flavor = "multi_thread")]
async fn kobo_export_follows_recorded_redirect() {
    let base = "https://bridge.test";
    let recording = export_recording(base);
    let target = recording.effective_url.clone().unwrap();
    let expected_body = recording.body.clone();
    let http = kobo_replay(base);

    let pulled = pull_kobo_with(&http, base).await.unwrap();

    assert_eq!(pulled.export_bytes, expected_body);
    assert_eq!(http.count_exact_url("GET", &recording.url), 1);
    assert_eq!(http.count_exact_url("GET", &target), 1);
    assert_eq!(
        http.authorization_values_for_url(&target),
        vec![Some(format!("Token {KOBO_TOKEN}"))]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn redirect_to_other_origin_drops_credentials() {
    let base = "https://bridge.test";
    let recording = export_recording(base);
    let external = "https://media.other.example/download.xlsx";
    let mut http = kobo_replay(base);
    http.routes.push(redirect_route(&recording.url, external));
    http.routes.push(ok_route(external, b"external export"));

    let pulled = pull_kobo_with(&http, base).await.unwrap();

    assert_eq!(pulled.export_bytes, b"external export");
    assert_eq!(
        http.authorization_values_for_url(&recording.url),
        vec![Some(format!("Token {KOBO_TOKEN}"))]
    );
    assert_eq!(http.authorization_values_for_url(external), vec![None]);
}

#[tokio::test(flavor = "multi_thread")]
async fn https_to_http_redirect_is_bridge_network() {
    let base = "https://bridge.test";
    let recording = export_recording(base);
    let target = recording
        .effective_url
        .as_ref()
        .unwrap()
        .replacen("https://", "http://", 1);
    let mut http = kobo_replay(base);
    http.routes.push(redirect_route(&recording.url, &target));
    http.routes.push(ok_route(&target, b"downgraded export"));

    let err = pull_kobo_with(&http, base).await.unwrap_err();

    assert_eq!(err.code(), "bridge_network");
    assert_eq!(http.count_exact_url("GET", &target), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn redirect_hop_limit_is_bridge_network() {
    let base = "https://bridge.test";
    let recording = export_recording(base);
    let final_url = format!("{base}/redirect-final");
    let mut http = kobo_replay(base);
    let mut source_url = recording.url.clone();
    for hop in 1..=6 {
        let target = format!("{base}/redirect-hop-{hop}");
        http.routes.push(redirect_route(&source_url, &target));
        source_url = target;
    }
    http.routes.push(redirect_route(&source_url, &final_url));
    http.routes.push(ok_route(&final_url, b"too many hops"));

    let err = pull_kobo_with(&http, base).await.unwrap_err();

    assert_eq!(err.code(), "bridge_network");
    assert_eq!(
        http.count_exact_url("GET", &format!("{base}/redirect-hop-6")),
        0
    );
    assert_eq!(http.count_exact_url("GET", &final_url), 0);
}
