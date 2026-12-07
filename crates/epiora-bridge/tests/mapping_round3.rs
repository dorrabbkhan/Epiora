use epiora_bridge::{records, redcap_dict, xlsform, BridgeImport, RecordSource, ReportKind};

mod bridge_testkit;
use bridge_testkit::*;

fn xls_import() -> BridgeImport {
    let form = xlsform::parse(include_bytes!("data/xlsform.xlsx")).expect("xlsform parses");
    records::map(
        &form,
        RecordSource::KoboCsv {
            name: "kobo_whitespace_empty_header.csv".to_string(),
            bytes: include_bytes!("data/kobo_whitespace_empty_header.csv").to_vec(),
        },
    )
    .expect("kobo whitespace export maps")
}

fn redcap_import() -> BridgeImport {
    let form = redcap_dict::parse(include_bytes!("data/redcap_dictionary.csv"))
        .expect("dictionary parses");
    records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: "redcap_whitespace_empty_header.csv".to_string(),
            bytes: include_bytes!("data/redcap_whitespace_empty_header.csv").to_vec(),
        },
    )
    .expect("redcap whitespace export maps")
}

#[test]
fn text_values_keep_whitespace() {
    let kobo = xls_import();
    assert_eq!(
        text_column(dataset(&kobo, "household"), "name"),
        vec![Some("  abc  ".to_string())]
    );

    let redcap = redcap_import();
    assert_eq!(
        text_column(dataset(&redcap, "redcap"), "med_name"),
        vec![Some("  abc  ".to_string())]
    );
}

#[test]
fn empty_header_columns_are_reported_by_position() {
    let kobo = xls_import();
    assert!(kobo.report.entries.iter().any(|entry| {
        entry.kind == ReportKind::UnmappedColumn
            && entry.dataset == "household"
            && entry.item == "column_3"
    }));

    let redcap = redcap_import();
    assert!(redcap.report.entries.iter().any(|entry| {
        entry.kind == ReportKind::UnmappedColumn
            && entry.dataset == "redcap"
            && entry.item == "column_3"
    }));
}
