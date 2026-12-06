use epiora_bridge::{
    records, redcap_dict, xlsform, BridgeImport, FieldKind, FormSpec, LinkKind, RecordSource,
    ReportKind,
};
use epiora_core::dataset::{ColumnData, Dataset};

fn xls_form() -> FormSpec {
    xlsform::parse(include_bytes!("data/xlsform.xlsx")).expect("xlsform parses")
}

fn kobo_import() -> BridgeImport {
    records::map(
        &xls_form(),
        RecordSource::KoboXlsx {
            name: "kobo_export.xlsx".to_string(),
            bytes: include_bytes!("data/kobo_export.xlsx").to_vec(),
        },
    )
    .expect("kobo export maps")
}

fn odk_zip_import() -> BridgeImport {
    records::map(
        &xls_form(),
        RecordSource::OdkZip {
            name: "odk_export.zip".to_string(),
            bytes: include_bytes!("data/odk_export.zip").to_vec(),
        },
    )
    .expect("odk zip export maps")
}

fn redcap_form() -> FormSpec {
    redcap_dict::parse(include_bytes!("data/redcap_dictionary.csv"))
        .expect("redcap dictionary parses")
}

fn redcap_import(file: &str) -> BridgeImport {
    let bytes = match file {
        "redcap_classic.csv" => include_bytes!("data/redcap_classic.csv").as_slice(),
        "redcap_longitudinal.csv" => include_bytes!("data/redcap_longitudinal.csv").as_slice(),
        "redcap_repeating.csv" => include_bytes!("data/redcap_repeating.csv").as_slice(),
        other => panic!("unknown test csv {other}"),
    };
    records::map(
        &redcap_form(),
        RecordSource::RedcapRawCsv {
            name: file.to_string(),
            bytes: bytes.to_vec(),
        },
    )
    .expect("redcap export maps")
}

fn dataset<'a>(import: &'a BridgeImport, name: &str) -> &'a Dataset {
    import
        .datasets
        .iter()
        .find(|d| d.id() == name)
        .unwrap_or_else(|| panic!("dataset {name} missing"))
}

fn column<'a>(dataset: &'a Dataset, name: &str) -> &'a ColumnData {
    &dataset
        .column(name)
        .unwrap_or_else(|_| panic!("column {name} missing"))
        .data
}

fn text_column(dataset: &Dataset, name: &str) -> Vec<Option<String>> {
    match column(dataset, name) {
        ColumnData::Text(values) => values.clone(),
        other => panic!("{name} is not text: {other:?}"),
    }
}

fn bool_column(dataset: &Dataset, name: &str) -> Vec<Option<bool>> {
    match column(dataset, name) {
        ColumnData::Boolean(values) => values.clone(),
        other => panic!("{name} is not boolean: {other:?}"),
    }
}

fn date_column(dataset: &Dataset, name: &str) -> Vec<Option<i32>> {
    match column(dataset, name) {
        ColumnData::Date(values) => values.clone(),
        other => panic!("{name} is not date: {other:?}"),
    }
}

fn some_text(values: &[&str]) -> Vec<Option<String>> {
    values.iter().map(|s| Some((*s).to_string())).collect()
}

#[test]
fn select_multiple_space_separated_splits_to_choice_fields() {
    let import = kobo_import();
    let root = dataset(&import, "household");
    assert_eq!(root.version(), 1);
    assert_eq!(
        text_column(root, "symptoms"),
        vec![Some("fever cough".to_string()), None]
    );
    assert_eq!(
        bool_column(root, "symptoms__fever"),
        vec![Some(true), Some(false)]
    );
    assert_eq!(
        bool_column(root, "symptoms__cough"),
        vec![Some(true), Some(false)]
    );
}

#[test]
fn multilingual_labels_keep_default_and_others() {
    let form = xls_form();
    let symptoms = form.datasets[0]
        .fields
        .iter()
        .find(|f| f.name == "symptoms" && matches!(f.kind, FieldKind::SelectMultipleOriginal))
        .expect("symptoms field");
    assert!(!form.datasets.iter().any(|dataset| {
        dataset.fields.iter().any(|field| {
            field.source_type.starts_with("begin_group")
                || field.source_type.starts_with("end_group")
        })
    }));
    assert_eq!(symptoms.label.as_deref(), Some("Symptoms"));
    assert_eq!(
        symptoms.translations.get("fr").map(String::as_str),
        Some("Symptômes")
    );
    assert_eq!(symptoms.choices[0].label, "Fever");
    assert_eq!(
        symptoms.choices[0]
            .translations
            .get("fr")
            .map(String::as_str),
        Some("Fièvre")
    );

    let import = kobo_import();
    let root = dataset(&import, "household");
    let index = root
        .columns()
        .iter()
        .position(|c| c.name == "symptoms")
        .expect("symptoms column");
    assert_eq!(root.meta()[index].prompt.as_deref(), Some("Symptoms"));
}

#[test]
fn repeat_group_becomes_linked_child() {
    for import in [kobo_import(), odk_zip_import()] {
        let child = dataset(&import, "members");
        assert_eq!(
            child.row_count(),
            if import.key.record == "_uuid" { 3 } else { 2 }
        );
        let link = import
            .links
            .iter()
            .find(|l| l.child == "members")
            .expect("members link");
        assert_eq!(link.parent, "household");
        assert_eq!(link.kind, LinkKind::RepeatGroup);
        assert_eq!(link.parent_key, vec![import.key.record.clone()]);
        let child_key = if import.key.record == "_uuid" {
            "_parent_uuid"
        } else {
            "PARENT_KEY"
        };
        assert_eq!(link.child_key, vec![child_key.to_string()]);
        assert!(!column(child, &import.key.record).is_empty());
        assert!(!column(child, child_key).is_empty());
    }
}

#[test]
fn multi_version_export_has_version_field_and_report() {
    let import = kobo_import();
    let root = dataset(&import, "household");
    assert_eq!(text_column(root, "_version"), some_text(&["v1", "v2"]));
    assert!(import.report.entries.iter().any(|entry| {
        entry.kind == ReportKind::VersionDifference
            && entry.item == "symptoms"
            && entry.message.contains("v2")
    }));

    let odk = odk_zip_import();
    let odk_root = dataset(&odk, "household");
    assert_eq!(
        text_column(odk_root, "FormVersion"),
        some_text(&["v1", "v2"])
    );
    assert!(odk
        .report
        .entries
        .iter()
        .any(|entry| { entry.kind == ReportKind::VersionDifference && entry.item == "symptoms" }));
}

#[test]
fn redcap_checkbox_columns_group_under_field() {
    let import = redcap_import("redcap_classic.csv");
    let root = dataset(&import, "redcap");
    assert_eq!(text_column(root, "symptoms"), some_text(&["1", "2", "1 2"]));
    assert_eq!(
        bool_column(root, "symptoms___1"),
        vec![Some(true), Some(false), Some(true)]
    );
    assert_eq!(
        bool_column(root, "symptoms___2"),
        vec![Some(false), Some(true), Some(true)]
    );
    let index = root
        .columns()
        .iter()
        .position(|c| c.name == "symptoms___1")
        .expect("symptoms___1 column");
    assert_eq!(root.meta()[index].prompt.as_deref(), Some("Fever"));
}

#[test]
fn redcap_date_mdy_parses_by_validation() {
    let import = redcap_import("redcap_classic.csv");
    let root = dataset(&import, "redcap");
    assert_eq!(
        date_column(root, "visit_date"),
        vec![Some(20_088), Some(20_090), Some(20_122)]
    );
}

#[test]
fn redcap_longitudinal_is_long_with_event() {
    let import = redcap_import("redcap_longitudinal.csv");
    let root = dataset(&import, "redcap");
    assert_eq!(root.row_count(), 3);
    assert_eq!(
        text_column(root, "redcap_event_name"),
        some_text(&["baseline_arm_1", "followup_arm_2", "baseline_arm_1"])
    );
    assert_eq!(
        text_column(root, "redcap_arm"),
        some_text(&["arm_1", "arm_2", "arm_1"])
    );
}

#[test]
fn redcap_repeating_instrument_is_child() {
    let import = redcap_import("redcap_repeating.csv");
    let child = dataset(&import, "medications");
    assert_eq!(child.row_count(), 2);
    assert_eq!(
        text_column(child, "med_name"),
        some_text(&["aspirin", "ibuprofen"])
    );
    let link = import
        .links
        .iter()
        .find(|l| l.child == "medications")
        .expect("medications link");
    assert_eq!(link.kind, LinkKind::RepeatingInstrument);
    assert_eq!(
        link.parent_key,
        vec!["record_id".to_string(), "redcap_event_name".to_string()]
    );
    assert_eq!(link.child_key, link.parent_key);
}

#[test]
fn unmapped_column_is_reported() {
    let import = kobo_import();
    assert!(import
        .report
        .entries
        .iter()
        .any(|entry| { entry.kind == ReportKind::UnmappedColumn && entry.item == "extra_col" }));
}
