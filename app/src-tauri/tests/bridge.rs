//! v1.2 Task 17 (spec §6.3, §8.3): desktop collection-bridge API pulls.
//! The Kobo/ODK recordings captured in Task 16 are replayed with only
//! their redacted origin and deliberate recorder page sizes rewritten.
//! REDCap has no API recording by owner decision, so its replay serves
//! the pinned export bytes through the documented project-API shape.

mod bridge_support;

use std::collections::BTreeMap;

use bridge_support::fixture;
use bridge_support::{
    kobo_form, kobo_replay, kobo_source, odk_form, odk_replay, odk_source, redcap_form,
    redcap_replay, redcap_source, ReplayHttp, Route, KOBO_TOKEN, ODK_PASSWORD, REDCAP_TOKEN,
};
use epiora_app::bridge::tokens::{MemoryTokenStore, TokenBackend, TokenStore};
use epiora_app::bridge::{list_forms, pull};
use epiora_bridge::{records, redcap_dict, xlsform, FieldKind, FormSpec, RecordSource};
use serde_json::Value as Json;

fn value_key(value: &epiora_core::dataset::Value) -> String {
    match value {
        epiora_core::dataset::Value::Text(s) => s.clone(),
        epiora_core::dataset::Value::Integer(n) => n.to_string(),
        epiora_core::dataset::Value::Real(x) => x.to_string(),
        epiora_core::dataset::Value::Boolean(b) => b.to_string(),
        epiora_core::dataset::Value::Date(d) => d.to_string(),
        epiora_core::dataset::Value::Time(t) => t.to_string(),
        epiora_core::dataset::Value::DateTime(t) => t.to_string(),
    }
}

fn assert_matches_golden(import: &epiora_bridge::BridgeImport, form: &FormSpec, golden_path: &str) {
    let golden: Json =
        serde_json::from_str(&std::fs::read_to_string(fixture(golden_path)).unwrap()).unwrap();
    assert_eq!(import.key.record, golden["key"]["record"].as_str().unwrap());
    assert_eq!(import.key.event.as_deref(), golden["key"]["event"].as_str());
    assert_eq!(
        import.key.instance.as_deref(),
        golden["key"]["instance"].as_str()
    );
    assert_eq!(
        serde_json::to_value(&import.links).unwrap(),
        golden["links"],
        "links"
    );
    let golden_datasets = golden["datasets"].as_array().unwrap();
    assert_eq!(
        import.datasets.len(),
        golden_datasets.len(),
        "dataset count"
    );
    for gd in golden_datasets {
        let name = gd["name"].as_str().unwrap();
        let dataset = import
            .datasets
            .iter()
            .find(|d| d.id() == name)
            .unwrap_or_else(|| panic!("dataset {name} missing"));
        assert_eq!(
            dataset.row_count() as u64,
            gd["row_count"].as_u64().unwrap(),
            "{name} rows"
        );
        assert_eq!(
            dataset.content_hash_hex(),
            gd["content_hash"].as_str().unwrap(),
            "{name} hash"
        );
        let schema = gd["schema"].as_array().unwrap();
        assert_eq!(dataset.columns().len(), schema.len(), "{name} schema width");
        for (column, expected) in dataset.columns().iter().zip(schema) {
            assert_eq!(
                column.name,
                expected["name"].as_str().unwrap(),
                "{name} column name"
            );
            assert_eq!(
                serde_json::to_value(column.data.value_type()).unwrap(),
                expected["type"],
                "{name} column {} type",
                column.name
            );
        }
        let labels: BTreeMap<String, String> = dataset
            .meta()
            .iter()
            .zip(dataset.columns())
            .filter_map(|(meta, column)| {
                meta.prompt
                    .as_ref()
                    .map(|p| (column.name.clone(), p.clone()))
            })
            .collect();
        for (column, label) in gd["labels"].as_object().unwrap() {
            assert_eq!(
                labels.get(column).map(String::as_str),
                Some(label.as_str().unwrap()),
                "{name} label {column}"
            );
        }
        for (column, expected) in gd["value_labels"].as_object().unwrap() {
            let index = dataset
                .columns()
                .iter()
                .position(|c| c.name == *column)
                .unwrap_or_else(|| panic!("{name} value-label column {column} missing"));
            let expected: BTreeMap<String, String> = expected
                .as_object()
                .unwrap()
                .iter()
                .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_string()))
                .collect();
            let field = form
                .datasets
                .iter()
                .find(|d| d.name == name)
                .and_then(|d| d.fields.iter().find(|field| field.name == *column))
                .unwrap_or_else(|| panic!("{name} form field {column} missing"));
            if field.kind == FieldKind::SelectMultipleOriginal {
                // Owner decision (2026-12-15): select_multiple choice
                // labels are report-only. The golden value_labels are
                // the field metadata's report, never a dataset label
                // set participating in content_hash.
                assert_eq!(
                    dataset.meta()[index].label_set.as_deref(),
                    None,
                    "{name} select_multiple label set must stay report-only"
                );
                let actual: BTreeMap<String, String> = field
                    .choices
                    .iter()
                    .map(|choice| (choice.code.clone(), choice.label.clone()))
                    .collect();
                assert_eq!(actual, expected, "{name} report-only value labels {column}");
            } else {
                let set_id = dataset.meta()[index].label_set.as_deref().unwrap();
                let set = dataset.label_sets().get(set_id).unwrap();
                let actual: BTreeMap<String, String> = set
                    .entries
                    .iter()
                    .map(|(value, label)| (value_key(value), label.clone()))
                    .collect();
                assert_eq!(actual, expected, "{name} value labels {column}");
            }
        }
    }
}

async fn pull_kobo(
    base: &str,
) -> (
    ReplayHttp,
    MemoryTokenStore,
    epiora_app::bridge::PulledExport,
) {
    let http = kobo_replay(base);
    let tokens = MemoryTokenStore::new();
    let source = kobo_source(base);
    tokens.set(&source, KOBO_TOKEN).unwrap();
    let out = pull(&http, &tokens, &source, &kobo_form()).await.unwrap();
    (http, tokens, out)
}

async fn pull_odk(
    base: &str,
) -> (
    ReplayHttp,
    MemoryTokenStore,
    epiora_app::bridge::PulledExport,
) {
    let http = odk_replay(base);
    let tokens = MemoryTokenStore::new();
    let source = odk_source(base);
    tokens.set(&source, ODK_PASSWORD).unwrap();
    let out = pull(&http, &tokens, &source, &odk_form()).await.unwrap();
    (http, tokens, out)
}

#[tokio::test(flavor = "multi_thread")]
async fn pull_replays_recorded_responses_to_golden() {
    let (http, _tokens, pulled) = pull_kobo("https://bridge.test").await;
    assert_eq!(
        http.count_exact_url(
            "GET",
            "https://bridge.test/api/v2/assets/aRcw5zcGzFJPrEV9U7AhcJ/data/?limit=1000"
        ),
        1
    );
    assert_eq!(http.count_urls_containing("/data/?limit=1000&start="), 4);
    assert_eq!(pulled.row_count, 9);
    let form = xlsform::parse(&pulled.form_bytes).unwrap();
    let import = records::map(
        &form,
        RecordSource::KoboXlsx {
            name: pulled.export_name.clone(),
            bytes: pulled.export_bytes.clone(),
        },
    )
    .unwrap();
    assert_matches_golden(&import, &form, "golden/kobo-epiora_bridge_kobo.json");

    let (http, _tokens, pulled) = pull_odk("https://bridge.test").await;
    assert_eq!(http.count_urls_containing(".svc/Submissions?$top=1000"), 1);
    assert_eq!(http.count_urls_containing("skiptoken="), 2);
    assert_eq!(http.count_urls_containing(")/members"), 5);
    assert_eq!(pulled.row_count, 5);
    let form = xlsform::parse(&pulled.form_bytes).unwrap();
    let import = records::map(
        &form,
        RecordSource::OdkZip {
            name: pulled.export_name.clone(),
            bytes: pulled.export_bytes.clone(),
        },
    )
    .unwrap();
    assert_matches_golden(&import, &form, "golden/odk-epiora_bridge_odk.json");

    // REDCap is export-file-only by the Task 16 owner decision. The
    // replay therefore follows REDCap's project-API request shape but
    // serves the pinned dictionary/raw CSV bytes, and the classic
    // validation-types project is the API-pull oracle.
    let base = "https://redcap.test";
    let http = redcap_replay(base, "validation-types-1");
    let tokens = MemoryTokenStore::new();
    let source = redcap_source(base);
    tokens.set(&source, REDCAP_TOKEN).unwrap();
    let pulled = pull(&http, &tokens, &source, &redcap_form()).await.unwrap();
    assert_eq!(pulled.row_count, 1);
    let form = redcap_dict::parse(&pulled.form_bytes).unwrap();
    let import = records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: pulled.export_name.clone(),
            bytes: pulled.export_bytes.clone(),
        },
    )
    .unwrap();
    assert_matches_golden(&import, &form, "golden/redcap-validation-types-1.json");
}

#[tokio::test(flavor = "multi_thread")]
async fn failed_page_creates_no_version() {
    let mut http = kobo_replay("https://bridge.test");
    http.fail_url_containing("start=4");
    let tokens = MemoryTokenStore::new();
    let source = kobo_source("https://bridge.test");
    tokens.set(&source, KOBO_TOKEN).unwrap();
    let err = pull(&http, &tokens, &source, &kobo_form())
        .await
        .unwrap_err();
    assert_eq!(err.code(), "bridge_network");
    assert_eq!(http.count_urls_containing("data.xlsx"), 0);

    let mut http = odk_replay("https://bridge.test");
    http.fail_url_containing("skiptoken=01eyJpbnN0YW5jZUlk");
    let tokens = MemoryTokenStore::new();
    let source = odk_source("https://bridge.test");
    tokens.set(&source, ODK_PASSWORD).unwrap();
    let err = pull(&http, &tokens, &source, &odk_form())
        .await
        .unwrap_err();
    assert_eq!(err.code(), "bridge_network");
    assert_eq!(http.count_urls_containing("submissions.csv.zip"), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn missing_stored_secret_is_bridge_auth_before_any_request() {
    let http = kobo_replay("https://bridge.test");
    let err = pull(
        &http,
        &MemoryTokenStore::new(),
        &kobo_source("https://bridge.test"),
        &kobo_form(),
    )
    .await
    .unwrap_err();
    assert_eq!(err.code(), "bridge_auth");
    assert_eq!(http.requests().len(), 0);
}

#[test]
fn token_lookup_reads_memory_regardless_of_the_remember_flag() {
    let tokens = TokenStore::new();
    let mut source = kobo_source("https://bridge.test");
    source.account = format!("memory-lookup-{}", std::process::id());
    source.remember = false;
    tokens.set(&source, KOBO_TOKEN).unwrap();

    source.remember = true;
    assert_eq!(tokens.get(&source).unwrap(), Some(KOBO_TOKEN.to_string()));
    tokens.forget(&source).unwrap();
}

#[test]
fn forget_clears_memory_secret() {
    let tokens = MemoryTokenStore::new();
    let source = kobo_source("https://bridge.test");
    tokens.set(&source, KOBO_TOKEN).unwrap();
    assert!(tokens
        .keys()
        .iter()
        .any(|k| k == "bridge:kobo:bridge.test:analyst"));
    tokens.forget(&source).unwrap();
    assert!(tokens.keys().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn token_never_in_logs_store_or_errors() {
    let dir = std::env::temp_dir().join(format!("epiora-bridge-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    {
        let key = [11u8; 32];
        let store = epiora_store_native::NativeStore::open(&dir.join("epiora.db"), &key).unwrap();
        store
            .exec("CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT)", &[])
            .unwrap();
        store
            .exec(
                "INSERT INTO settings (k, v) VALUES ('bridge.last', 'kobo')",
                &[],
            )
            .unwrap();
    }
    let log_path = dir.join("app.log");
    std::fs::write(&log_path, "bridge pull started\nbridge pull finished\n").unwrap();

    let (http, tokens, pulled) = pull_kobo("https://bridge.test").await;
    let keys = tokens.keys();
    assert!(keys.iter().any(|k| k == "bridge:kobo:bridge.test:analyst"));
    let mut serialized = serde_json::to_string(&pulled).unwrap();
    let mut auth_http = kobo_replay("https://bridge.test");
    auth_http.fail_url_containing("/data/?limit=1000");
    let err = pull(
        &auth_http,
        &MemoryTokenStore::new(),
        &kobo_source("https://bridge.test"),
        &kobo_form(),
    )
    .await
    .unwrap_err();
    serialized.push_str(&format!("{err}\n{err:?}\n"));
    serialized.push_str(&serde_json::to_string(&err).unwrap());
    std::fs::write(&log_path, serialized).unwrap();

    for file in [dir.join("epiora.db"), log_path] {
        let bytes = std::fs::read(&file).unwrap();
        for secret in [KOBO_TOKEN, ODK_PASSWORD, REDCAP_TOKEN] {
            assert!(
                !bytes.windows(secret.len()).any(|w| w == secret.as_bytes()),
                "secret appeared in {}",
                file.display()
            );
        }
    }
    assert!(keys.iter().all(|key| !key.contains(KOBO_TOKEN)));
    let _ = http;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn self_hosted_url_with_port_and_path() {
    let base = "https://bridge.test:8443/self-hosted/kobo";
    let (http, tokens, pulled) = pull_kobo(base).await;
    let requests = http.requests();
    assert!(requests.iter().any(
        |(_, url)| url.starts_with("https://bridge.test:8443/self-hosted/kobo/api/v2/assets/")
    ));
    assert!(!requests.iter().any(|(_, url)| url.contains("//api/v2")));
    assert_eq!(pulled.row_count, 9);
    assert!(tokens
        .keys()
        .iter()
        .any(|key| key == "bridge:kobo:bridge.test:8443:analyst"));

    let mut http = kobo_replay(base);
    // The form-list route is not part of the pull recordings; it is a
    // small synthetic one-asset page over the same self-hosted origin.
    let list = serde_json::to_vec(&serde_json::json!({
        "count": 1,
        "next": null,
        "previous": null,
        "results": [{
            "uid": "aRcw5zcGzFJPrEV9U7AhcJ",
            "name": "Epiora bridge test (Kobo)",
            "asset_type": "survey",
            "deployed_version_id": "vGRTzx89gzwLSL4b7sqemj"
        }]
    }))
    .unwrap();
    http.routes.push(Route {
        method: "GET".to_string(),
        url: format!("{base}/api/v2/assets/?asset_type=survey"),
        body_contains: None,
        status: 200,
        headers: Vec::new(),
        body: list,
    });
    let forms = list_forms(&http, &tokens, &kobo_source(base))
        .await
        .unwrap();
    assert_eq!(forms.len(), 1);
    assert_eq!(forms[0].id, kobo_form().id);
}
