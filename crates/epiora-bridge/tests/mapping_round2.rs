use epiora_bridge::{records, redcap_dict, xlsform, LinkKind, RecordSource, ReportKind};
use epiora_core::dataset::ValueType;

mod bridge_testkit;
use bridge_testkit::*;

#[test]
fn xlsform_metadata_fields_map_once_with_types() {
    let form = xlsform::parse(include_bytes!("data/xlsform_metadata.xlsx"))
        .expect("metadata xlsform parses");
    let field = |name: &str| {
        form.datasets[0]
            .fields
            .iter()
            .find(|field| field.name == name)
            .unwrap_or_else(|| panic!("{name} field missing"))
    };
    assert_eq!(field("start").value_type, ValueType::DateTime);
    assert_eq!(field("end").value_type, ValueType::DateTime);
    assert_eq!(field("today").value_type, ValueType::Date);
    for name in [
        "deviceid",
        "username",
        "phonenumber",
        "audit",
        "simserial",
        "subscriberid",
        "email",
    ] {
        assert_eq!(field(name).value_type, ValueType::Text, "{name} type");
    }

    let import = records::map(
        &form,
        RecordSource::KoboCsv {
            name: "kobo_metadata_export.csv".to_string(),
            bytes: include_bytes!("data/kobo_metadata_export.csv").to_vec(),
        },
    )
    .expect("metadata export maps");
    let root = dataset(&import, "main");
    let metadata_names = [
        "start",
        "end",
        "today",
        "deviceid",
        "username",
        "phonenumber",
        "audit",
        "simserial",
        "subscriberid",
        "email",
    ];
    for name in metadata_names {
        assert_eq!(
            root.columns()
                .iter()
                .filter(|column| column.name == name)
                .count(),
            1,
            "{name} column count"
        );
    }
    assert_eq!(datetime_column(root, "start"), vec![Some(1_704_157_323)]);
    assert_eq!(datetime_column(root, "end"), vec![Some(1_704_164_645)]);
    assert_eq!(date_column(root, "today"), vec![Some(19_724)]);
    assert_eq!(
        text_column(root, "deviceid"),
        vec![Some("device-1".to_string())]
    );
    assert_eq!(
        text_column(root, "username"),
        vec![Some("enumerator1".to_string())]
    );
    assert_eq!(
        text_column(root, "phonenumber"),
        vec![Some("+15551234567".to_string())]
    );
    assert_eq!(
        text_column(root, "audit"),
        vec![Some("audit.csv".to_string())]
    );
    assert_eq!(
        text_column(root, "simserial"),
        vec![Some("sim-1".to_string())]
    );
    assert_eq!(
        text_column(root, "subscriberid"),
        vec![Some("subscriber-1".to_string())]
    );
    assert_eq!(
        text_column(root, "email"),
        vec![Some("enum@example.org".to_string())]
    );
    assert_eq!(integer_column(root, "age"), vec![Some(42)]);
    assert_not_unmapped(&import, &metadata_names);
}

#[test]
fn redcap_instrument_repeating_in_one_event_keeps_nonrepeating_rows() {
    let form = redcap_dict::parse(include_bytes!("data/redcap_mixed_dictionary.csv"))
        .expect("mixed redcap dictionary parses");
    let import = records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: "redcap_mixed_repeating.csv".to_string(),
            bytes: include_bytes!("data/redcap_mixed_repeating.csv").to_vec(),
        },
    )
    .expect("mixed redcap export maps");
    let root = dataset(&import, "redcap");
    assert_eq!(root.row_count(), 1);
    assert_eq!(
        text_column(root, "med_name"),
        vec![Some("aspirin".to_string())]
    );
    assert_eq!(text_column(root, "record_id"), vec![Some("1".to_string())]);
    assert_eq!(
        text_column(root, "redcap_event_name"),
        vec![Some("baseline_arm_1".to_string())]
    );

    let child = dataset(&import, "medications");
    assert_eq!(child.row_count(), 2);
    assert_eq!(
        text_column(child, "med_name"),
        vec![
            Some("ibuprofen".to_string()),
            Some("paracetamol".to_string())
        ]
    );
    assert_eq!(
        text_column(child, "record_id"),
        vec![Some("1".to_string()), Some("1".to_string())]
    );
    assert_eq!(
        text_column(child, "redcap_event_name"),
        vec![
            Some("followup_arm_2".to_string()),
            Some("followup_arm_2".to_string())
        ]
    );
    assert_eq!(
        integer_column(child, "redcap_repeat_instance"),
        vec![Some(1), Some(2)]
    );
    assert_eq!(import.key.record, "record_id");
    assert_eq!(import.key.event.as_deref(), Some("redcap_event_name"));
    assert_eq!(
        import.key.instance.as_deref(),
        Some("redcap_repeat_instance")
    );
    let link = import
        .links
        .iter()
        .find(|link| link.child == "medications")
        .expect("medications link");
    assert_eq!(link.kind, LinkKind::RepeatingInstrument);
    assert_eq!(
        link.parent_key,
        vec!["record_id".to_string(), "redcap_event_name".to_string()]
    );
}

#[test]
fn redcap_time_hh_mm_ss_parses_as_time() {
    let form = redcap_dict::parse(include_bytes!("data/redcap_time_dictionary.csv"))
        .expect("time redcap dictionary parses");
    let med_time = form.datasets[0]
        .fields
        .iter()
        .find(|field| field.name == "med_time")
        .expect("med_time field");
    assert_eq!(med_time.value_type, ValueType::Time);

    let import = records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: "redcap_time.csv".to_string(),
            bytes: include_bytes!("data/redcap_time.csv").to_vec(),
        },
    )
    .expect("time redcap export maps");
    assert_eq!(
        time_column(dataset(&import, "redcap"), "med_time"),
        vec![Some(45_296)]
    );
}

#[test]
fn time_values_with_iso_zone_and_fraction_parse() {
    let form = xlsform::parse(&xlsx(&[
        (
            "survey",
            sheet(&[
                &["type", "name", "label"],
                &["time", "med_time", "Medication time"],
            ]),
        ),
        ("settings", sheet(&[&["form_id"], &["main"]])),
    ]))
    .expect("time xlsform parses");
    let csv = concat!(
        "_uuid,med_time\n",
        "u1,13:39:00.000+03:00\n",
        "u2,13:39:00+03:00\n",
        "u3,13:39:00Z\n",
        "u4,13:39+0300\n",
        "u5,13:39:00.999Z\n",
        "u6,13:39:00+25:00\n",
        "u7,13:39:00+03:\n",
    );

    let import = records::map(
        &form,
        RecordSource::KoboCsv {
            name: "time_export.csv".to_string(),
            bytes: csv.as_bytes().to_vec(),
        },
    )
    .expect("time export maps");
    assert_eq!(
        time_column(dataset(&import, "main"), "med_time"),
        vec![
            Some(49_140),
            Some(49_140),
            Some(49_140),
            Some(49_140),
            Some(49_140),
            None,
            None,
        ]
    );
    let coercion = import
        .report
        .entries
        .iter()
        .find(|entry| entry.kind == ReportKind::CoercedValues && entry.item == "med_time")
        .expect("malformed zones are reported as coerced values");
    assert_eq!(coercion.dataset, "main");
    assert_eq!(
        coercion.message,
        "2 non-missing values did not fit the target type"
    );
}

#[test]
fn datetime_values_reject_malformed_iso_zone() {
    let form = xlsform::parse(&xlsx(&[
        (
            "survey",
            sheet(&[&["type", "name", "label"], &["datetime", "start", "Start"]]),
        ),
        ("settings", sheet(&[&["form_id"], &["main"]])),
    ]))
    .expect("datetime xlsform parses");
    let csv = concat!(
        "_uuid,start\n",
        "u1,2024-01-02T01:02:03Z\n",
        "u2,2024-01-02T01:02:03+03:00\n",
        "u3,2024-01-02T01:02:03-0300\n",
        "u4,2024-01-02T01:02:03+03\n",
        "u5,2024-01-02T01:02:03+25:00\n",
        "u6,2024-01-02T01:02:03+03:\n",
        "u7,2024-01-02T01:02:03+junk\n",
    );

    let import = records::map(
        &form,
        RecordSource::KoboCsv {
            name: "datetime_export.csv".to_string(),
            bytes: csv.as_bytes().to_vec(),
        },
    )
    .expect("datetime export maps");
    assert_eq!(
        datetime_column(dataset(&import, "main"), "start"),
        vec![
            Some(1_704_157_323),
            Some(1_704_157_323),
            Some(1_704_157_323),
            Some(1_704_157_323),
            None,
            None,
            None,
        ]
    );
    let coercion = import
        .report
        .entries
        .iter()
        .find(|entry| entry.kind == ReportKind::CoercedValues && entry.item == "start")
        .expect("malformed zones are reported as coerced values");
    assert_eq!(coercion.dataset, "main");
    assert_eq!(
        coercion.message,
        "3 non-missing values did not fit the target type"
    );
}
