//! Synthetic nested-repeat OData crawls. No fixture bytes are edited or
//! reused here: every root, repeat and nested-repeat page is constructed
//! for these regression tests.

use super::{odk_form, odk_source, ReplayHttp, Route, ODK_PASSWORD};
use epiora_app::bridge::pull;
use epiora_app::bridge::tokens::MemoryTokenStore;
use serde_json::{json, Value as Json};

fn add_get(http: &mut ReplayHttp, url: &str, status: u16, body: Vec<u8>) {
    http.routes.push(Route {
        method: "GET".to_string(),
        url: url.to_string(),
        body_contains: None,
        status,
        headers: Vec::new(),
        body,
    });
}

fn page(rows: Vec<Json>, next: Option<String>) -> Vec<u8> {
    let mut page = json!({ "value": rows });
    if let Some(next) = next {
        page["@odata.nextLink"] = json!(next);
    }
    serde_json::to_vec(&page).unwrap()
}

struct NestedUrls {
    root_page_1: String,
    root_page_2: String,
    repeat_page_1: String,
    repeat_page_2: String,
    nested_page_1: String,
    nested_page_2: String,
    zip: String,
}

fn nested_urls(base: &str) -> NestedUrls {
    let form_base = format!("{base}/v1/projects/1/forms/epiora_bridge_odk");
    let service = format!("{form_base}.svc");
    let root_page_1 = format!("{service}/Submissions?$top=1000");
    let root_page_2 = format!("{service}/Submissions?%24top=1000&%24skiptoken=root-page-2");
    let repeat_page_1 = format!("{service}/Submissions('root-1')/members");
    let repeat_page_2 = format!("{repeat_page_1}?%24skiptoken=member-page-2");
    let nested_page_1 = format!("{service}/Submissions('root-1')/members('member-1')/visits");
    let nested_page_2 = format!("{nested_page_1}?%24skiptoken=visit-page-2");
    NestedUrls {
        root_page_1,
        root_page_2,
        repeat_page_1,
        repeat_page_2,
        nested_page_1,
        nested_page_2,
        zip: format!("{form_base}/submissions.csv.zip?attachments=false"),
    }
}

fn nested_replay(base: &str, fail_nested_second_page: bool) -> ReplayHttp {
    let urls = nested_urls(base);
    let mut http = ReplayHttp::new();
    http.add_post_body(
        &format!("{base}/v1/sessions"),
        ODK_PASSWORD,
        200,
        br#"{"token":"session-token"}"#.to_vec(),
    );
    add_get(
        &mut http,
        &format!("{base}/v1/projects/1/forms/epiora_bridge_odk"),
        200,
        br#"{"name":"Nested repeat form"}"#.to_vec(),
    );
    add_get(
        &mut http,
        &format!("{base}/v1/projects/1/forms/epiora_bridge_odk.xlsx"),
        200,
        b"synthetic xlsx".to_vec(),
    );

    let root_nav = "Submissions('root-1')/members";
    let nested_nav = "Submissions('root-1')/members('member-1')/visits";
    add_get(
        &mut http,
        &urls.root_page_1,
        200,
        page(
            vec![json!({
                "__id": "root-1",
                "members@odata.navigationLink": root_nav,
            })],
            Some(urls.root_page_2.clone()),
        ),
    );
    add_get(
        &mut http,
        &urls.root_page_2,
        200,
        page(vec![json!({ "__id": "root-2" })], None),
    );
    add_get(
        &mut http,
        &urls.repeat_page_1,
        200,
        page(
            vec![json!({
                "__id": "member-1",
                "visits": {
                    "visit@odata.navigationLink": nested_nav,
                },
            })],
            Some(urls.repeat_page_2.clone()),
        ),
    );
    add_get(
        &mut http,
        &urls.repeat_page_2,
        200,
        page(vec![json!({ "__id": "member-2" })], None),
    );
    add_get(
        &mut http,
        &urls.nested_page_1,
        200,
        page(
            vec![json!({ "__id": "visit-1" })],
            Some(urls.nested_page_2.clone()),
        ),
    );
    add_get(
        &mut http,
        &urls.nested_page_2,
        if fail_nested_second_page { 500 } else { 200 },
        if fail_nested_second_page {
            b"server error".to_vec()
        } else {
            page(vec![json!({ "__id": "visit-2" })], None)
        },
    );
    add_get(&mut http, &urls.zip, 200, b"synthetic zip".to_vec());
    http
}

async fn pull_nested(
    http: &ReplayHttp,
    base: &str,
) -> Result<epiora_app::bridge::PulledExport, epiora_app::bridge::BridgeError> {
    let tokens = MemoryTokenStore::new();
    let source = odk_source(base);
    tokens.set(&source, ODK_PASSWORD).unwrap();
    pull(http, &tokens, &source, &odk_form()).await
}

#[tokio::test(flavor = "multi_thread")]
async fn odk_nested_repeat_paginates_all_levels() {
    let base = "https://odk-nested.test";
    let urls = nested_urls(base);
    let http = nested_replay(base, false);

    let pulled = pull_nested(&http, base).await.unwrap();

    assert_eq!(pulled.row_count, 2);
    for url in [
        urls.root_page_1,
        urls.root_page_2,
        urls.repeat_page_1,
        urls.repeat_page_2,
        urls.nested_page_1,
        urls.nested_page_2,
    ] {
        assert_eq!(http.count_exact_url("GET", &url), 1, "{url}");
    }
    assert_eq!(http.count_exact_url("GET", &urls.zip), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn odk_nested_repeat_failed_page_creates_no_version() {
    let base = "https://odk-nested.test";
    let urls = nested_urls(base);
    let http = nested_replay(base, true);

    let err = pull_nested(&http, base).await.unwrap_err();

    assert_eq!(err.code(), "bridge_network");
    assert_eq!(http.count_exact_url("GET", &urls.nested_page_2), 1);
    assert_eq!(http.count_exact_url("GET", &urls.zip), 0);
}
